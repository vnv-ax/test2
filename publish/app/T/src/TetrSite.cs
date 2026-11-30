using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace T;

// Мост обёртка → страница (попадает в JS как window.TetrSite).
// Хранилище статей: data\drawer — по одному .json на статью
// (текст + пометки + закладки + план). Все файлы шифруются паролем
// (AES-GCM, ключ со страницы после замка), сами имена — открытым текстом.
// Все методы отвечают JSON-строкой: { ok:true, … } или { ok:false, reason }.
[ComVisible(true)]
public class TetrSiteHost
{
    public bool IsShell() => true;


    public static string DrawerDir => Path.Combine(Program.DataDir, "drawer");
    private static string KeyFile => Path.Combine(Program.DataDir, "key.json");

    // Ключ шифрования: приходит со страницы после ввода пароля, живёт только в памяти.
    private static byte[]? _key;

    private static string SafeName(string name)
    {
        var n = Path.GetFileName(name?.Trim() ?? "");
        if (string.IsNullOrWhiteSpace(n)) throw new ArgumentException("пустое имя файла");
        if (!n.EndsWith(".json", StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("в хранилище разрешены только .json");
        return n;
    }

    // — Пароль: метаданные читает страница (проверка пароля — тоже на странице) —

    // Открытая шапка {v, iter, salt, verifierSalt, verifier} или "" если пароля ещё нет.
    public string GetKeyMeta() => File.Exists(KeyFile) ? File.ReadAllText(KeyFile) : "";

    // Страница после успешной проверки передаёт ключ и шапку; шапка пишется в data\key.json.
    public string SetKey(string meta, string keyHex)
    {
        try
        {
            Directory.CreateDirectory(Program.DataDir);
            File.WriteAllText(KeyFile, meta ?? "");
            _key = HexToBytes(keyHex ?? "");
            if (_key is { Length: 32 }) Program.Log("key: set");
            return "{\"ok\":true}";
        }
        catch (Exception ex)
        {
            Program.Log("key: set failed — " + ex.Message);
            return JsonErr(ex.Message);
        }
    }

    // → { ok, items: [{ name, bytes, mtime }] } — mtime: unix-секунды
    public string ListArticles()
    {
        try
        {
            Directory.CreateDirectory(DrawerDir);
            var items = Directory.EnumerateFiles(DrawerDir, "*.json")
                .Select(f => new FileInfo(f))
                .OrderByDescending(fi => fi.LastWriteTimeUtc)
                .Select(fi => JsonSerializer.Serialize(new
                {
                    name = fi.Name,
                    bytes = fi.Length,
                    mtime = new DateTimeOffset(fi.LastWriteTimeUtc).ToUnixTimeSeconds()
                }));
            return "{\"ok\":true,\"items\":[" + string.Join(",", items) + "]}";
        }
        catch (Exception ex)
        {
            return JsonErr(ex.Message);
        }
    }

    // → { ok, name, json }
    public string ReadArticle(string name)
    {
        try
        {
            var path = Path.Combine(DrawerDir, SafeName(name));
            return JsonSerializer.Serialize(new { ok = true, name = Path.GetFileName(path), json = TryDecrypt(File.ReadAllText(path)) });
        }
        catch (Exception ex)
        {
            return JsonErr(ex.Message);
        }
    }

    // Атомарная запись: временный файл в той же папке, затем замена.
    // → { ok, name }
    public string WriteArticle(string name, string text)
    {
        var n = "";
        try
        {
            Directory.CreateDirectory(DrawerDir);
            n = SafeName(name);
            var path = Path.Combine(DrawerDir, n);
            var tmp = path + ".tmp";
            File.WriteAllText(tmp, Encrypt(text ?? ""));
            File.Move(tmp, path, overwrite: true);
            Program.Log("drawer: saved " + n);
            return JsonSerializer.Serialize(new { ok = true, name = n });
        }
        catch (Exception ex)
        {
            Program.Log("drawer: save failed — " + ex.Message);
            return JsonErr(ex.Message);
        }
    }

    // → { ok, name }
    public string RenameArticle(string oldName, string newName)
    {
        try
        {
            var from = Path.Combine(DrawerDir, SafeName(oldName));
            var to = Path.Combine(DrawerDir, SafeName(newName));
            if (!File.Exists(from)) return JsonErr("файла нет");
            if (File.Exists(to)) return JsonErr("файл с таким именем уже есть");
            File.Move(from, to);
            Program.Log("drawer: renamed " + Path.GetFileName(from) + " → " + Path.GetFileName(to));
            return JsonSerializer.Serialize(new { ok = true, name = Path.GetFileName(to) });
        }
        catch (Exception ex)
        {
            return JsonErr(ex.Message);
        }
    }

    // → { ok }
    public string DeleteArticle(string name)
    {
        try
        {
            File.Delete(Path.Combine(DrawerDir, SafeName(name)));
            return "{\"ok\":true}";
        }
        catch (Exception ex)
        {
            return JsonErr(ex.Message);
        }
    }

    // — Шифрование: AES-GCM, файл-обёртка {enc:"t1", iv, d}, d = шифртекст || тег —

    private static string Encrypt(string text)
    {
        if (_key is null) return text; // до замка страница не пишет в хранилище
        using var aes = new AesGcm(_key, 16);
        var iv = RandomNumberGenerator.GetBytes(12);
        var plain = Encoding.UTF8.GetBytes(text);
        var cipher = new byte[plain.Length];
        var tag = new byte[16];
        aes.Encrypt(iv, plain, cipher, tag);
        var d = new byte[cipher.Length + tag.Length];
        Buffer.BlockCopy(cipher, 0, d, 0, cipher.Length);
        Buffer.BlockCopy(tag, 0, d, cipher.Length, tag.Length);
        return JsonSerializer.Serialize(new { enc = "t1", iv = Convert.ToBase64String(iv), d = Convert.ToBase64String(d) });
    }

    private static string TryDecrypt(string raw)
    {
        if (!raw.StartsWith("{\"enc\":")) return raw; // старый открытый файл — читаем как есть
        if (_key is null) throw new ArgumentException("файл зашифрован, но пароль ещё не введён");
        try
        {
            using var doc = JsonDocument.Parse(raw);
            var root = doc.RootElement;
            if (root.GetProperty("enc").GetString() != "t1") return raw;
            var iv = Convert.FromBase64String(root.GetProperty("iv").GetString()!);
            var d = Convert.FromBase64String(root.GetProperty("d").GetString()!);
            using var aes = new AesGcm(_key, 16);
            var cipher = new byte[d.Length - 16];
            var tag = new byte[16];
            Buffer.BlockCopy(d, 0, cipher, 0, cipher.Length);
            Buffer.BlockCopy(d, cipher.Length, tag, 0, 16);
            var plain = new byte[cipher.Length];
            aes.Decrypt(iv, cipher, tag, plain);
            return Encoding.UTF8.GetString(plain);
        }
        catch (CryptographicException)
        {
            throw new ArgumentException("не расшифровывается — файл записан другим паролем?");
        }
    }

    private static byte[] HexToBytes(string hex)
    {
        var b = new byte[hex.Length / 2];
        for (var i = 0; i < b.Length; i++) b[i] = Convert.ToByte(hex.Substring(i * 2, 2), 16);
        return b;
    }

    private static string JsonErr(string reason) =>
        JsonSerializer.Serialize(new { ok = false, reason });
}
