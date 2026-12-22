using UnrealBuildTool;

public class PerfectMotionTarget : TargetRules
{
	public PerfectMotionTarget(TargetInfo Target) : base(Target)
	{
		Type = TargetType.Game;
		DefaultBuildSettings = BuildSettingsVersion.Latest;
		IncludeOrderVersion = EngineIncludeOrderVersion.Latest;
		ExtraModuleNames.Add("PerfectMotion");
	}
}
