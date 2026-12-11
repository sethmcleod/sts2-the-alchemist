#if STS2_V0115
using MegaCrit.Sts2.Core.Modding;
#else
using Godot;
using MegaCrit.Sts2.Core.Platform.Steam;
using Steamworks;
#endif

namespace Alchemist.AlchemistCode.Steam;

internal static class WebPage
{
    public static void Open(string url)
    {
#if STS2_V0115
        ModHelper.OpenLink(url);
#else
        if (SteamInitializer.Initialized && SteamUtils.IsOverlayEnabled())
            SteamFriends.ActivateGameOverlayToWebPage(url);
        else
            OS.ShellOpen(url);
#endif
    }
}
