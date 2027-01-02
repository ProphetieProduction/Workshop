using namespace GrokInjury;
int Differences=0;
for(int S=0;S<10;++S)
for(int P=0;P<10;++P)
for(int A=0;A<=12;++A)
for(int B=0;B<=12;++B){
    FNeutralState Ref{};
    Ref.Stun=S;Ref.Physical=P;Ref.Pending=A;Ref.PendingPhysical=B;
    const bool Leave=Ref.Resolve();
    GrokInjury::Round State{S,P};
    const auto R=Resolve(State,{A,B});
    if(!R.Accepted || R.Withdraw!=int(Leave) || R.Critical!=int(Ref.Critical()) ||
       State.Out!=int(Ref.Out) || State.Stun!=Ref.Stun || State.Physical!=Ref.Physical ||
       R.Penalty!=Ref.Penalty() || !FMath::IsNearlyEqual(R.Pace,Ref.Pace()))++Differences;
}
UE_LOG(LogTemp,Display,TEXT("Urban Brawl comparison: %d differences in 16900 impacts"),Differences);
Expect(!Differences,1);
GrokInjury::Round Hurt{8,7};
Expect(Resolve(Hurt,{5,0}).Critical && Hurt.Physical==10,2);
Expect(!Resolve(Hurt,{1,1}).Withdraw,3);
Career Player{0,0,250};
Expect(!RecordWrist(Player,false) && RecordWrist(Player,true),4);
Expect(Modifiers(Player).ReloadFactor==1.3f && Modifiers(Player).SkillLoss==.06f,5);
GrokInjury::Visit Offer{2030,2031,200,1,1};
Expect(Clinic(Player,Offer,true)==Status::TooEarly,6);
Offer.Year++;
Expect(Clinic(Player,Offer,false)==Status::Quoted && Player.Credits==250,7);
Offer.Committed=1;
Expect(Clinic(Player,Offer,true)==Status::Busy,8);
Offer.Committed=0;
Expect(Clinic(Player,Offer,true)==Status::Installed && Player.Credits==50,9);
Expect(Modifiers(Player).ReloadFactor==1 && !RecordWrist(Player,true),10);
Expect(Clinic(Player,Offer,true)==Status::Unneeded && Player.Credits==50,11);
