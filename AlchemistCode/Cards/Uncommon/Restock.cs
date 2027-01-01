using Alchemist.AlchemistCode.Commands;
using Alchemist.AlchemistCode.Powers;
using BaseLib.Utils;
using MegaCrit.Sts2.Core.Entities.Cards;
using MegaCrit.Sts2.Core.GameActions.Multiplayer;

namespace Alchemist.AlchemistCode.Cards.Uncommon;

[CardTheme(CardTheme.Mix)]
public class Restock : AlchemistCard
{
    public Restock() : base(1, CardType.Skill, CardRarity.Uncommon, TargetType.Self)
    {
        WithNumberedPower<RestockPower>(2, 1);
        WithTips(_ => Mixing.MixTips(upgraded: true));
    }

    protected override async Task OnPlay(PlayerChoiceContext choiceContext, CardPlay play)
    {
        await CommonActions.ApplySelf<RestockPower>(choiceContext, this);
    }
}
