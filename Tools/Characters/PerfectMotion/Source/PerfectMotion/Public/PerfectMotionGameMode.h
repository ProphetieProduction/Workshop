#pragma once

#include "CoreMinimal.h"
#include "GameFramework/GameModeBase.h"
#include "PerfectMotionGameMode.generated.h"

class USkeletalMesh;
class UAnimSequence;
class APerfectMotionCharacter;
class AController;

/**
 * Hub Perfect Motion: spawn Orlando (corps exporté + tenue Unreal de base),
 * zone s'habiller, La Vieille pour entrer/conduire.
 */
UCLASS()
class PERFECTMOTION_API APerfectMotionGameMode : public AGameModeBase
{
	GENERATED_BODY()

public:
	APerfectMotionGameMode();
	virtual void StartPlay() override;
	virtual void RestartPlayer(AController* NewPlayer) override;

protected:
	void BindHero(APerfectMotionCharacter* Hero);
	void SpawnVehicle();
	bool bVehicleSpawned = false;

	UPROPERTY(EditAnywhere, Category = "PerfectMotion")
	TSoftObjectPtr<USkeletalMesh> BodyMesh;

	UPROPERTY(EditAnywhere, Category = "PerfectMotion")
	TSoftObjectPtr<USkeletalMesh> FaceMesh;

	UPROPERTY(EditAnywhere, Category = "PerfectMotion")
	TSoftObjectPtr<USkeletalMesh> OutfitMesh;

	UPROPERTY(EditAnywhere, Category = "PerfectMotion")
	TSoftObjectPtr<USkeletalMesh> FallbackBodyMesh;

	UPROPERTY(EditAnywhere, Category = "PerfectMotion")
	TSoftObjectPtr<UAnimSequence> IdleAnim;

	UPROPERTY(EditAnywhere, Category = "PerfectMotion")
	TSoftObjectPtr<UAnimSequence> WalkAnim;

	UPROPERTY(EditAnywhere, Category = "PerfectMotion")
	TSoftObjectPtr<UAnimSequence> RunAnim;

	/** Position monde (alignée sur PM_VehicleSpawn du level). */
	UPROPERTY(EditAnywhere, Category = "PerfectMotion")
	FVector VehicleSpawn = FVector(600.f, 0.f, 40.f);

	UPROPERTY(EditAnywhere, Category = "PerfectMotion")
	FRotator VehicleRot = FRotator(0.f, 90.f, 0.f);
};
