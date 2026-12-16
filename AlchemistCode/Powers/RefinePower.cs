using System.Runtime.CompilerServices;
using Alchemist.AlchemistCode.Commands;
using MegaCrit.Sts2.Core.Commands;
using MegaCrit.Sts2.Core.Entities.Cards;
using MegaCrit.Sts2.Core.Entities.Creatures;
using MegaCrit.Sts2.Core.Entities.Players;
using MegaCrit.Sts2.Core.Entities.Powers;
using MegaCrit.Sts2.Core.GameActions.Multiplayer;
using MegaCrit.Sts2.Core.HoverTips;
using MegaCrit.Sts2.Core.Localization.DynamicVars;
using MegaCrit.Sts2.Core.Models;

namespace Alchemist.AlchemistCode.Powers;

public class RefinePower : AlchemistPower
{
    public override PowerType Type => PowerType.Buff;
    public override PowerStackType StackType => PowerStackType.Counter;

    protected override IEnumerable<DynamicVar> CanonicalVars => new[] { new DynamicVar("ExtraReplay", 0) };

    protected override IEnumerable<IHoverTip> ExtraHoverTips =>
        new[] { HoverTipFactory.Static(StaticHoverTip.ReplayStatic) };

    private static readonly object Mark = new();
    private static readonly ConditionalWeakTable<CardModel, object> Refined = new();

    internal static void CarryOver(CardModel original, CardModel copy)
    {
        if (Refined.TryGetValue(original, out _)) Refined.AddOrUpdate(copy, Mark);
    }

    private void SyncExtraReplay() => DynamicVars["ExtraReplay"].BaseValue = Math.Max(0, Amount - 1);

    public override Task AfterApplied(Creature? applier, CardModel? cardSource)
    {
        SyncExtraReplay();
        return Task.CompletedTask;
    }

    public override Task AfterPowerAmountChanged(PlayerChoiceContext choiceContext, PowerModel power, decimal amount,
        Creature? applier, CardModel? cardSource)
    {
        if (power == this) SyncExtraReplay();
        return Task.CompletedTask;
    }

    public override Task AfterCardGeneratedForCombat(CardModel card, Player? creator)
    {
        if (card.Owner != Owner.Player || !Mixing.IsMix(card) || Refined.TryGetValue(card, out _))
            return Task.CompletedTask;
        var replay = Amount;
        if (!card.IsUpgraded)
        {
            if (!card.IsUpgradable) return Task.CompletedTask;
            CardCmd.Upgrade(card);
            replay--;
        }
        if (replay > 0) card.BaseReplayCount += replay;
        Refined.AddOrUpdate(card, Mark);
        Flash();
        return Task.CompletedTask;
    }
}
