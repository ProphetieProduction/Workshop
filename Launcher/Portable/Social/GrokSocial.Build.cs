using System.IO;
using UnrealBuildTool;

public class GrokSocial : ModuleRules
{
    public GrokSocial(ReadOnlyTargetRules target) : base(target)
    {
        Type = ModuleType.External;
        if (target.Platform != UnrealTargetPlatform.Win64)
            throw new BuildException("Build a native GrokStory library for this platform first.");
        PublicSystemIncludePaths.Add(ModuleDirectory);
        PublicAdditionalLibraries.Add(Path.Combine(ModuleDirectory, "GrokStoryNative.lib"));
    }
}
