using UnrealBuildTool;

public class PerfectMotionEditorTarget : TargetRules
{
	public PerfectMotionEditorTarget(TargetInfo Target) : base(Target)
	{
		Type = TargetType.Editor;
		DefaultBuildSettings = BuildSettingsVersion.Latest;
		IncludeOrderVersion = EngineIncludeOrderVersion.Latest;
		ExtraModuleNames.Add("PerfectMotion");
	}
}
