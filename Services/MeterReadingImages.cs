using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using SkiaSharp;

namespace NhaTro.Services;

public sealed class MeterReadingImages(
    IWebHostEnvironment environment,
    IDataProtectionProvider protection,
    ILogger<MeterReadingImages> logger)
{
    private const string PrivatePrefix = "private/meter-readings/";
    private const string LegacyPrefix = "uploads/meter-readings/";
    private static readonly TimeSpan DraftLifetime = TimeSpan.FromHours(24);
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    public const int MaxUploadBytes = 5 * 1024 * 1024;

    private readonly ITimeLimitedDataProtector _protector = protection
        .CreateProtector("NhaTro.MeterReadingImage.v1").ToTimeLimitedDataProtector();
    private readonly string _root = Path.Combine(environment.ContentRootPath, "App_Data", "meter-reading-images");
    private long _nextCleanup;

    public static async Task<Upload> ReadUploadAsync(IFormFile image, CancellationToken cancellationToken)
    {
        if (image.Length is <= 0 or > MaxUploadBytes)
            throw new ArgumentException("Ảnh công tơ phải có dung lượng từ 1 byte đến 5 MB.");

        using var buffer = new MemoryStream((int)image.Length);
        await image.CopyToAsync(buffer, cancellationToken);
        var bytes = buffer.ToArray();
        using var data = SKData.CreateCopy(bytes);
        using var codec = SKCodec.Create(data);
        var extension = codec?.EncodedFormat switch
        {
            SKEncodedImageFormat.Jpeg => ".jpg",
            SKEncodedImageFormat.Png => ".png",
            SKEncodedImageFormat.Webp => ".webp",
            _ => throw new ArgumentException("Chỉ hỗ trợ ảnh công tơ JPG, PNG hoặc WEBP hợp lệ.")
        };

        if (codec!.Info.Width <= 0 || codec.Info.Height <= 0 || (long)codec.Info.Width * codec.Info.Height > 20_000_000)
            throw new ArgumentException("Ảnh công tơ vượt quá giới hạn 20 megapixel.");

        using var bitmap = new SKBitmap(codec.Info.WithColorType(SKColorType.Bgra8888));
        if (codec.GetPixels(bitmap.Info, bitmap.GetPixels()) != SKCodecResult.Success)
            throw new ArgumentException("Ảnh công tơ bị lỗi hoặc chưa được tải đủ.");

        return new Upload(bytes, extension, EncodeForOcr(bitmap, codec.EncodedOrigin));
    }

    private static byte[] EncodeForOcr(SKBitmap bitmap, SKEncodedOrigin origin)
    {
        var width = bitmap.Width;
        var height = bitmap.Height;
        var swap = origin is SKEncodedOrigin.LeftTop or SKEncodedOrigin.RightTop or SKEncodedOrigin.RightBottom or SKEncodedOrigin.LeftBottom;
        var scale = Math.Min(1f, 2560f / Math.Max(width, height));
        using var normalized = new SKBitmap(
            Math.Max(1, (int)Math.Round((swap ? height : width) * scale)),
            Math.Max(1, (int)Math.Round((swap ? width : height) * scale)));
        using var canvas = new SKCanvas(normalized);
        canvas.Clear(SKColors.White);
        canvas.Scale(scale);
        switch (origin)
        {
            case SKEncodedOrigin.TopRight: canvas.Translate(width, 0); canvas.Scale(-1, 1); break;
            case SKEncodedOrigin.BottomRight: canvas.Translate(width, height); canvas.RotateDegrees(180); break;
            case SKEncodedOrigin.BottomLeft: canvas.Translate(0, height); canvas.Scale(1, -1); break;
            case SKEncodedOrigin.LeftTop: canvas.RotateDegrees(90); canvas.Scale(1, -1); break;
            case SKEncodedOrigin.RightTop: canvas.Translate(height, 0); canvas.RotateDegrees(90); break;
            case SKEncodedOrigin.RightBottom: canvas.Translate(height, width); canvas.RotateDegrees(90); canvas.Scale(-1, 1); break;
            case SKEncodedOrigin.LeftBottom: canvas.Translate(0, width); canvas.RotateDegrees(-90); break;
        }
        canvas.DrawBitmap(bitmap, 0, 0, new SKSamplingOptions(SKFilterMode.Linear));
        using var encoded = normalized.Encode(SKEncodedImageFormat.Jpeg, 92);
        return encoded.ToArray();
    }

    public async Task<string> StageAsync(Upload upload, int organizationId, int userId, int roomId, DateOnly month,
        CancellationToken cancellationToken)
    {
        var draft = new Draft(Guid.NewGuid().ToString("N") + upload.Extension, organizationId, userId, roomId, month);
        var directory = Path.Combine(_root, "drafts");
        Directory.CreateDirectory(directory);
        await File.WriteAllBytesAsync(Path.Combine(directory, draft.FileName), upload.Original, cancellationToken);
        RemoveExpiredDrafts(directory);
        return _protector.Protect(JsonSerializer.Serialize(draft, JsonOptions), DraftLifetime);
    }

    public string ValidateDraft(string imageId, int organizationId, int userId, int roomId, DateOnly month)
    {
        try
        {
            var draft = JsonSerializer.Deserialize<Draft>(_protector.Unprotect(imageId), JsonOptions);
            if (draft != null && draft.OrganizationId == organizationId && draft.UserId == userId
                && draft.RoomId == roomId && draft.Month == month && ValidName(draft.FileName))
                return draft.FileName;
        }
        catch (CryptographicException) { }
        catch (JsonException) { }

        throw new ArgumentException("Ảnh đã hết hạn hoặc không thuộc phòng và kỳ đang chọn. Vui lòng chọn lại ảnh.");
    }

    public async Task<Upload> ReadDraftAsync(string fileName, CancellationToken cancellationToken)
    {
        var path = Path.Combine(_root, "drafts", fileName);
        if (!File.Exists(path))
            throw new ArgumentException("Ảnh đã hết hạn. Vui lòng chọn lại ảnh công tơ.");

        await using var stream = File.OpenRead(path);
        return await ReadUploadAsync(new FormFile(stream, 0, stream.Length, "image", fileName), cancellationToken);
    }

    public static string Reference(string fileName) => PrivatePrefix + fileName;

    public void PromoteDraft(string fileName)
    {
        var destination = Path.Combine(_root, fileName);
        if (File.Exists(destination)) return;

        var draft = Path.Combine(_root, "drafts", fileName);
        if (!File.Exists(draft))
            throw new ArgumentException("Ảnh đã hết hạn. Vui lòng chọn lại ảnh công tơ.");

        var temporary = Path.Combine(_root, Guid.NewGuid().ToString("N") + ".tmp");
        try
        {
            File.Copy(draft, temporary);
            File.Move(temporary, destination);
        }
        catch (IOException) when (File.Exists(destination)) { }
        finally { TryDelete(temporary); }
    }

    public async Task<string> SaveAsync(Upload upload, CancellationToken cancellationToken)
    {
        Directory.CreateDirectory(_root);
        var name = Guid.NewGuid().ToString("N") + upload.Extension;
        var path = Path.Combine(_root, name);
        try { await File.WriteAllBytesAsync(path, upload.Original, cancellationToken); }
        catch { TryDelete(path); throw; }
        return Reference(name);
    }

    public void Delete(string? reference)
    {
        if (Resolve(environment, reference) is { } image) TryDelete(image.FullPath);
    }

    private void RemoveExpiredDrafts(string directory)
    {
        var now = DateTime.UtcNow;
        var next = Interlocked.Read(ref _nextCleanup);
        if (now.Ticks < next || Interlocked.CompareExchange(ref _nextCleanup, now.AddHours(1).Ticks, next) != next)
            return;

        foreach (var path in Directory.EnumerateFiles(directory))
            if (File.GetLastWriteTimeUtc(path) < now - DraftLifetime - TimeSpan.FromHours(1)) TryDelete(path);
    }

    private void TryDelete(string path)
    {
        try { File.Delete(path); }
        catch (IOException) { logger.LogWarning("Could not delete a meter reading image file."); }
        catch (UnauthorizedAccessException) { logger.LogWarning("Could not delete a meter reading image file."); }
    }

    public static StoredImage? Resolve(IWebHostEnvironment environment, string? reference)
    {
        if (string.IsNullOrWhiteSpace(reference)) return null;

        var webRoot = environment.WebRootPath ?? Path.Combine(environment.ContentRootPath, "wwwroot");
        var root = reference.StartsWith(PrivatePrefix, StringComparison.Ordinal)
            ? Path.Combine(environment.ContentRootPath, "App_Data", "meter-reading-images")
            : reference.StartsWith(LegacyPrefix, StringComparison.Ordinal)
                ? Path.Combine(webRoot, "uploads", "meter-readings")
                : null;
        var fileName = reference[(reference.LastIndexOf('/') + 1)..];
        if (root == null || !ValidName(fileName) || reference.Count(c => c == '/') != 2) return null;

        var path = Path.Combine(root, fileName);
        return File.Exists(path) ? new StoredImage(path, ContentType(fileName)!) : null;
    }

    private static bool ValidName(string name) => name.Length != 0 && !name.Any(c => c is '/' or '\\' or ':')
        && name == Path.GetFileName(name) && ContentType(name) != null;

    private static string? ContentType(string name) => Path.GetExtension(name).ToLowerInvariant() switch
    {
        ".jpg" or ".jpeg" => "image/jpeg",
        ".png" => "image/png",
        ".webp" => "image/webp",
        _ => null
    };

    public sealed record Upload(byte[] Original, string Extension, byte[] OcrJpeg);
    public sealed record StoredImage(string FullPath, string ContentType);
    private sealed record Draft(string FileName, int OrganizationId, int UserId, int RoomId, DateOnly Month);
}
