using System.Collections.Generic;
using System.Linq;
using BaseLib.BaseLibScenes;
using Godot;
using HarmonyLib;
using MegaCrit.Sts2.Core.Nodes.Rewards;
using MegaCrit.Sts2.Core.Nodes.Screens;

namespace Alchemist.AlchemistCode.Patches;

[HarmonyPatch(typeof(NCustomLinkedRewardSet), "_Ready")]
public static class BrewRewardFocusPatches
{
    public static void Postfix(NCustomLinkedRewardSet __instance)
    {
        __instance.FocusMode = Control.FocusModeEnum.All;
        __instance.Connect(Control.SignalName.FocusEntered, Callable.From(() =>
        {
            var container = __instance.GetNodeOrNull<Control>("%RewardContainer");
            var first = container?.GetChildren().OfType<NRewardButton>()
                .FirstOrDefault(b => b.IsVisibleInTree());
            first?.CallDeferred(Control.MethodName.GrabFocus);
        }));
        var screen = FindScreen(__instance);
        if (screen != null) BrewRewardNeighborPatches.Wire(screen);
    }

    private static NRewardsScreen? FindScreen(Node node)
    {
        for (var parent = node.GetParent(); parent != null; parent = parent.GetParent())
            if (parent is NRewardsScreen screen) return screen;
        return null;
    }
}

[HarmonyPatch(typeof(NRewardsScreen), "UpdateScreenState")]
public static class BrewRewardNeighborPatches
{
    private static readonly AccessTools.FieldRef<NRewardsScreen, List<Control>> RewardButtons =
        AccessTools.FieldRefAccess<NRewardsScreen, List<Control>>("_rewardButtons");

    public static void Postfix(NRewardsScreen __instance) => Wire(__instance);

    public static void Wire(NRewardsScreen screen)
    {
        var entries = RewardButtons(screen).Where(IsLive).ToList();
        for (var i = 0; i < entries.Count; i++)
        {
            if (entries[i] is not NCustomLinkedRewardSet set) continue;
            var buttons = Buttons(set);
            if (buttons.Count == 0) continue;
            var above = i > 0 ? entries[i - 1] : null;
            var below = i < entries.Count - 1 ? entries[i + 1] : null;
            for (var j = 0; j < buttons.Count; j++)
            {
                var button = buttons[j];
                var up = j > 0 ? buttons[j - 1] : EntryFromBelow(above) ?? button;
                var down = j < buttons.Count - 1 ? buttons[j + 1] : EntryFromAbove(below) ?? button;
                button.FocusNeighborLeft = button.GetPath();
                button.FocusNeighborRight = button.GetPath();
                button.FocusNeighborTop = up.GetPath();
                button.FocusNeighborBottom = down.GetPath();
            }
            if (above != null) above.FocusNeighborBottom = buttons[0].GetPath();
            if (below != null) below.FocusNeighborTop = buttons[^1].GetPath();
        }
    }

    private static Control? EntryFromAbove(Control? entry) =>
        entry is NCustomLinkedRewardSet set ? Buttons(set).FirstOrDefault() ?? entry : entry;

    private static Control? EntryFromBelow(Control? entry) =>
        entry is NCustomLinkedRewardSet set ? Buttons(set).LastOrDefault() ?? entry : entry;

    private static List<NRewardButton> Buttons(NCustomLinkedRewardSet set) =>
        set.GetNodeOrNull<Control>("%RewardContainer")?.GetChildren().OfType<NRewardButton>()
            .Where(IsLive).ToList() ?? new List<NRewardButton>();

    private static bool IsLive(Control control) =>
        GodotObject.IsInstanceValid(control) && control.IsInsideTree() && !control.IsQueuedForDeletion();
}
