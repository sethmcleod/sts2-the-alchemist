using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using MegaCrit.Sts2.Core.Helpers;
using MegaCrit.Sts2.Core.Debug;
using MegaCrit.Sts2.Core.Localization;
using MegaCrit.Sts2.Core.Modding;
using MegaCrit.Sts2.Core.Multiplayer.Transport.Steam;
using MegaCrit.Sts2.Core.Nodes;
using MegaCrit.Sts2.Core.Nodes.CommonUi;
using MegaCrit.Sts2.Core.Nodes.Multiplayer;
using MegaCrit.Sts2.Core.Platform.Steam;
using Steamworks;

namespace Alchemist.AlchemistCode.Steam;

internal static class BranchGuard
{
    private const ulong BetaItemId = 3780726901;
    private const ulong MainItemId = 3781688551;
    private const string BetaBranch = "public-beta";
    private const string PublicBranch = "public";

    private static readonly Regex WorkshopPath = new(@"/workshop/content/\d+/(\d+)(?:/|$)");

    public static void Initialize()
    {
        if (CommandLineHelper.HasArg("alchemist-test-branch-popup"))
        {
            MainFile.Logger.Info("[BranchGuard] test flag: showing the branch popup.");
            TaskHelper.RunSafely(ShowPopup());
            return;
        }
        var orphans = FindOrphanedOverrides();
        if (orphans.Count == 0)
        {
            MainFile.Logger.Info("[BranchGuard] Every override matches the running game build.");
            return;
        }
        MainFile.Logger.Error("[BranchGuard] This build was compiled against a different build of the "
            + "game: these overrides have no base method in the running build and will never be called: "
            + string.Join(", ", orphans));
        TaskHelper.RunSafely(ShowPopup());
    }

    internal static List<string> FindOrphanedOverrides()
    {
        Type?[] types;
        try
        {
            types = typeof(MainFile).Assembly.GetTypes();
        }
        catch (ReflectionTypeLoadException e)
        {
            types = e.Types;
        }
        var orphans = new List<string>();
        foreach (var type in types)
        {
            if (type == null || type.IsInterface) continue;
            const BindingFlags declared = BindingFlags.DeclaredOnly | BindingFlags.Instance
                | BindingFlags.Public | BindingFlags.NonPublic;
            foreach (var method in type.GetMethods(declared))
            {
                if (!method.IsVirtual || method.IsAbstract) continue;
                if ((method.Attributes & MethodAttributes.NewSlot) != 0) continue;
                if (method.GetBaseDefinition() != method) continue;
                orphans.Add($"{type.Name}.{method.Name}");
            }
        }
        return orphans;
    }

    private static string CurrentBranch()
    {
        if (!SteamInitializer.Initialized) return PublicBranch;
        if (!SteamApps.GetCurrentBetaName(out var name, 128)) return PublicBranch;
        return string.IsNullOrWhiteSpace(name) ? PublicBranch : name;
    }

    private static ulong? InstalledItem()
    {
        var mod = ModManager.Mods.FirstOrDefault(m => m.manifest?.id == MainFile.ModId);
        if (mod?.path == null || mod.modSource != ModSource.SteamWorkshop) return null;
        var match = WorkshopPath.Match(mod.path.Replace('\\', '/'));
        return match.Success && ulong.TryParse(match.Groups[1].Value, out var id) ? id : null;
    }

    private static async Task ShowPopup()
    {
        var modals = await ModalSlot.WaitUntilFree(() => NGame.Instance?.MainMenu != null);

        var branch = CurrentBranch();
        var itemBranch = InstalledItem() switch
        {
            BetaItemId => BetaBranch,
            MainItemId => PublicBranch,
            _ => null,
        };
        var key = itemBranch == branch ? "ALCHEMIST-GAME_UPDATED" : "ALCHEMIST-BRANCH_MISMATCH";
        MainFile.Logger.Info($"[BranchGuard] Showing {key} over the main menu (branch '{branch}', "
            + $"Workshop item branch '{itemBranch ?? "none"}').");
        var popup = NGenericPopup.Create();
        if (popup == null) return;
        modals.Add(popup);
        var body = new LocString("settings_ui", $"{key}.body");
        body.Add("currentBranch", branch);
        body.Add("gameVersion", ReleaseInfoManager.Instance.ReleaseInfo?.Version ?? "?");
        var open = await popup.WaitForConfirmation(
            body,
            new LocString("settings_ui", $"{key}.header"),
            new LocString("settings_ui", "ALCHEMIST-BRANCH_MISMATCH.continue"),
            new LocString("settings_ui", "ALCHEMIST-BRANCH_MISMATCH.open"));
        if (!open) return;

        var itemId = branch == BetaBranch ? BetaItemId : MainItemId;
        var url = $"https://steamcommunity.com/sharedfiles/filedetails/?id={itemId}";
        MainFile.Logger.Info($"[BranchGuard] Opening the Workshop item for branch '{branch}': {url}");
        WebPage.Open(url);
    }
}
