using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace T;

// Мост между страницей и приложением: ключ шифрования и архив листов.
// Каждый лист архива — отдельный файл в data\drawer, зашифрованный AES-GCM
// тем же ключом, что выводится из пароля. Ключ хранится только в памяти
// процесса, пока приложение открыто; в key.json лежат лишь сведения о пароле.
[ComVisible(true)]
public class TetrSiteHost
{
	private static byte[]? _key;

	public static string DrawerDir => Path.Combine(Program.DataDir, "drawer");

	private static string KeyFile => Path.Combine(Program.DataDir, "key.json");

	// Страница различает запуск в приложении и просто в браузере.
	public bool IsShell()
	{
		return true;
	}

	public string GetKeyMeta()
	{
		if (!File.Exists(KeyFile))
		{
			return "";
		}
		return File.ReadAllText(KeyFile);
	}

	// Вызывается при вводе пароля: ключ приходит шестнадцатеричной строкой и
	// остаётся в памяти до закрытия приложения.
	public string SetKey(string meta, string keyHex)
	{
		try
		{
			byte[] key = HexToBytes(keyHex ?? "");
			if (key.Length != 32) throw new ArgumentException("некорректный ключ шифрования");
			Directory.CreateDirectory(Program.DataDir);
			string tempFile = KeyFile + ".tmp";
			File.WriteAllText(tempFile, meta ?? "");
			File.Move(tempFile, KeyFile, overwrite: true);
			_key = key;
			Program.Log("key: set");
			return "{\"ok\":true}";
		}
		catch (Exception ex)
		{
			Program.Log("key: set failed — " + ex.Message);
			return JsonErr(ex.Message);
		}
	}

	// ————— Архив: список, чтение, запись, переименование, удаление —————

	// Имя файла архива: только имя без папок и только с расширением .json.
	private static string SafeName(string name)
	{
		string? fileName = Path.GetFileName(name?.Trim() ?? "");
		if (string.IsNullOrWhiteSpace(fileName))
		{
			throw new ArgumentException("пустое имя файла");
		}
		if (!fileName.EndsWith(".json", StringComparison.OrdinalIgnoreCase))
		{
			throw new ArgumentException("в хранилище разрешены только .json");
		}
		return fileName;
	}

	public string ListArticles()
	{
		try
		{
			Directory.CreateDirectory(DrawerDir);
			IEnumerable<string> items = from path in Directory.EnumerateFiles(DrawerDir, "*.json")
				let file = new FileInfo(path)
				orderby file.LastWriteTimeUtc descending
				select JsonSerializer.Serialize(new
				{
					name = file.Name,
					bytes = file.Length,
					mtime = new DateTimeOffset(file.LastWriteTimeUtc).ToUnixTimeSeconds()
				});
			return "{\"ok\":true,\"items\":[" + string.Join(",", items) + "]}";
		}
		catch (Exception ex)
		{
			return JsonErr(ex.Message);
		}
	}

	public string ReadArticle(string name)
	{
		try
		{
			string fileName = SafeName(name);
			return JsonSerializer.Serialize(new
			{
				ok = true,
				name = fileName,
				json = Decrypt(File.ReadAllText(Path.Combine(DrawerDir, fileName)))
			});
		}
		catch (Exception ex)
		{
			return JsonErr(ex.Message);
		}
	}

	// Файл пишется целиком через временный соседний файл: если запись сорвётся,
	// на месте остаётся прежний лист, а не половина нового.
	public string WriteArticle(string name, string text)
	{
		try
		{
			Directory.CreateDirectory(DrawerDir);
			string fileName = SafeName(name);
			string path = Path.Combine(DrawerDir, fileName);
			string tempPath = path + ".tmp";
			File.WriteAllText(tempPath, Encrypt(text ?? ""));
			File.Move(tempPath, path, overwrite: true);
			Program.Log("drawer: saved " + fileName);
			return JsonSerializer.Serialize(new
			{
				ok = true,
				name = fileName
			});
		}
		catch (Exception ex)
		{
			Program.Log("drawer: save failed — " + ex.Message);
			return JsonErr(ex.Message);
		}
	}

	public string RenameArticle(string oldName, string newName)
	{
		try
		{
			string oldPath = Path.Combine(DrawerDir, SafeName(oldName));
			string newPath = Path.Combine(DrawerDir, SafeName(newName));
			if (!File.Exists(oldPath))
			{
				return JsonErr("файла нет");
			}
			if (File.Exists(newPath))
			{
				return JsonErr("файл с таким именем уже есть");
			}
			File.Move(oldPath, newPath);
			Program.Log("drawer: renamed " + Path.GetFileName(oldPath) + " → " + Path.GetFileName(newPath));
			return JsonSerializer.Serialize(new
			{
				ok = true,
				name = Path.GetFileName(newPath)
			});
		}
		catch (Exception ex)
		{
			return JsonErr(ex.Message);
		}
	}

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

	// ————— Шифрование —————

	// Файл — JSON { enc: "t1", iv, d }: случайная метка nonce (iv) и текст
	// вместе с контрольной суммой (d). Формат t1 тот же, что был всегда.
	private const string Tag = "t1";

	private static string Encrypt(string text)
	{
		// Без ключа (пароль не введён) в архив не пишется ничего — открытый текст на диск не попадает.
		if (_key == null || _key.Length != 32)
		{
			throw new ArgumentException("нет ключа — пароль не введён");
		}
		byte[] nonce = RandomNumberGenerator.GetBytes(12);
		byte[] plain = Encoding.UTF8.GetBytes(text);
		byte[] cipher = new byte[plain.Length];
		byte[] checksum = new byte[16];
		using AesGcm aes = new AesGcm(_key, 16);
		aes.Encrypt(nonce, plain, cipher, checksum);
		byte[] body = new byte[cipher.Length + checksum.Length];
		Buffer.BlockCopy(cipher, 0, body, 0, cipher.Length);
		Buffer.BlockCopy(checksum, 0, body, cipher.Length, checksum.Length);
		return JsonSerializer.Serialize(new
		{
			enc = Tag,
			iv = Convert.ToBase64String(nonce),
			d = Convert.ToBase64String(body)
		});
	}

	// Читаются только зашифрованные файлы формата t1. Неверный пароль виден
	// по контрольной сумме: она не сходится.
	private static string Decrypt(string raw)
	{
		if (_key == null)
		{
			throw new ArgumentException("пароль ещё не введён");
		}
		try
		{
			using JsonDocument document = JsonDocument.Parse(raw);
			JsonElement root = document.RootElement;
			if (root.GetProperty("enc").GetString() != Tag)
			{
				throw new ArgumentException("файл не в формате архива");
			}
			byte[] nonce = Convert.FromBase64String(root.GetProperty("iv").GetString()!);
			byte[] body = Convert.FromBase64String(root.GetProperty("d").GetString()!);
			byte[] cipher = new byte[body.Length - 16];
			byte[] checksum = new byte[16];
			Buffer.BlockCopy(body, 0, cipher, 0, cipher.Length);
			Buffer.BlockCopy(body, cipher.Length, checksum, 0, checksum.Length);
			byte[] plain = new byte[cipher.Length];
			using AesGcm aes = new AesGcm(_key, 16);
			aes.Decrypt(nonce, cipher, checksum, plain);
			return Encoding.UTF8.GetString(plain);
		}
		catch (Exception ex) when (ex is CryptographicException || ex is JsonException || ex is KeyNotFoundException || ex is FormatException || ex is IndexOutOfRangeException)
		{
			throw new ArgumentException("не расшифровывается — файл записан другим паролем или повреждён");
		}
	}

	private static byte[] HexToBytes(string hex)
	{
		byte[] bytes = new byte[hex.Length / 2];
		for (int i = 0; i < bytes.Length; i++)
		{
			bytes[i] = Convert.ToByte(hex.Substring(i * 2, 2), 16);
		}
		return bytes;
	}

	private static string JsonErr(string reason)
	{
		return JsonSerializer.Serialize(new
		{
			ok = false,
			reason = reason
		});
	}
}
