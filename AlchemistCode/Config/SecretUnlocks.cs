using System.Text.Json;
using System.Text.Json.Nodes;
using Godot;
using MegaCrit.Sts2.Core.Saves;
using FileAccess = Godot.FileAccess;
#if STS2_V0115
using MegaCrit.Sts2.Core.Modding;
#endif

namespace Alchemist.AlchemistCode.Config;

internal static class SecretUnlocks
{
    private const string FileName = "alchemist.json";
    private const string UnlockedKey = "cheatsUnlocked";

    private static int? _readProfile;
    private static bool _unlocked;

    public static bool IsUnlocked
    {
        get
        {
            if (CurrentProfile() is not { } profile) return false;

            if (profile != _readProfile)
            {
                _unlocked = Load(profile);
                _readProfile = profile;
            }

            return _unlocked;
        }
    }

    public static bool Unlock()
    {
        if (CurrentProfile() is not { } profile) return false;
        if (!Save(profile)) return false;

        _readProfile = profile;
        _unlocked = true;
        return true;
    }

    private static string Payload => new JsonObject { [UnlockedKey] = true }.ToJsonString();

    private static bool Parse(string? text, string source)
    {
        if (text == null) return false;

        try
        {
            return JsonNode.Parse(text)?[UnlockedKey]?.GetValue<bool>() ?? false;
        }
        catch (Exception e) when (e is JsonException or InvalidOperationException or FormatException)
        {
            MainFile.Logger.Error($"Could not read {source}, thus the secrets stay locked: {e.Message}");
            return false;
        }
    }

    private static string LegacyPath(int profile) =>
        UserDataPathProvider.GetProfileScopedBasePath(profile) + "/" + FileName;

    private static string? ReadLegacy(int profile)
    {
        var path = LegacyPath(profile);
        return FileAccess.FileExists(path) ? FileAccess.GetFileAsString(path) : null;
    }

#if STS2_V0115
    private static ModStorage Storage => ModStorage.For(MainFile.ModId);

    private static string StorageName(int profile) => $"profile{profile}/{FileName}";

    private static bool Load(int profile)
    {
        var name = StorageName(profile);
        if (Storage.Exists(name)) return Parse(Storage.ReadText(name), name);
        if (!Parse(ReadLegacy(profile), LegacyPath(profile))) return false;

        if (Save(profile))
            MainFile.Logger.Info($"Moved the secrets unlock for profile {profile} into mod storage.");
        return true;
    }

    private static bool Save(int profile)
    {
        if (Storage.WriteText(StorageName(profile), Payload)) return true;

        MainFile.Logger.Error($"Could not save the secrets unlock for profile {profile}.");
        return false;
    }
#else
    private static bool Load(int profile) => Parse(ReadLegacy(profile), LegacyPath(profile));

    private static bool Save(int profile)
    {
        var path = LegacyPath(profile);
        DirAccess.MakeDirRecursiveAbsolute(path.GetBaseDir());
        using var file = FileAccess.Open(path, FileAccess.ModeFlags.Write);
        if (file == null)
        {
            MainFile.Logger.Error($"Could not save the secrets unlock to {path} ({FileAccess.GetOpenError()}).");
            return false;
        }

        file.StoreString(Payload);
        return true;
    }
#endif

    private static int? CurrentProfile() =>
        SaveManager.Instance is { IsProfileInitialized: true } save ? save.CurrentProfileId : null;
}
