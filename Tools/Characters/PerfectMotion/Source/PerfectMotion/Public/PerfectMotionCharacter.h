#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Character.h"
#include "PerfectMotionCharacter.generated.h"

class UCameraComponent;
class USpringArmComponent;
class UGarageDriverComponent;
class USkeletalMesh;
class UAnimSequence;

/**
 * Hub Perfect Motion: marcher, s'habiller (tenue Unreal de base), entrer en voiture.
 */
UCLASS()
class PERFECTMOTION_API APerfectMotionCharacter : public ACharacter
{
	GENERATED_BODY()

public:
	APerfectMotionCharacter();

	virtual void SetupPlayerInputComponent(UInputComponent* PlayerInputComponent) override;
	virtual void BeginPlay() override;
	virtual void Tick(float DeltaSeconds) override;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Camera")
	USpringArmComponent* SpringArm;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Camera")
	UCameraComponent* Camera;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Garage")
	UGarageDriverComponent* Driver;

	/** Mesh tenue Unreal de base (WI_DefaultGarment / MHC Outfits) — suit le corps via LeaderPose. */
	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Clothing")
	USkeletalMeshComponent* OutfitMesh;

	/** Visage MH exporté — suit le corps via LeaderPose. */
	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Clothing")
	USkeletalMeshComponent* FaceMesh;

	UFUNCTION(BlueprintCallable, Category = "PerfectMotion")
	void ApplyBody(USkeletalMesh* InBody);

	UFUNCTION(BlueprintCallable, Category = "PerfectMotion")
	void ApplyFace(USkeletalMesh* InFace);

	UFUNCTION(BlueprintCallable, Category = "PerfectMotion")
	void ApplyOutfit(USkeletalMesh* InOutfit);

	UFUNCTION(BlueprintCallable, Category = "PerfectMotion")
	void SetDressed(bool bInDressed);

	UFUNCTION(BlueprintCallable, Category = "PerfectMotion")
	void ToggleDress();

	UFUNCTION(BlueprintCallable, Category = "PerfectMotion")
	void CycleMotion();

	UFUNCTION(BlueprintCallable, Category = "PerfectMotion")
	void SetMotionClips(UAnimSequence* Idle, UAnimSequence* Walk, UAnimSequence* Run);

protected:
	void MoveForward(float V);
	void MoveRight(float V);
	void LookYaw(float V);
	void LookPitch(float V);
	void OnInteract();
	void OnSprintPressed();
	void OnSprintReleased();
	void RefreshLocomotionAnim();
	void PlayBodyClip(UAnimSequence* Clip);

	UPROPERTY(VisibleAnywhere, Category = "PerfectMotion")
	bool bDressed = true;

	UPROPERTY(VisibleAnywhere, Category = "PerfectMotion")
	bool bSprinting = false;

	UPROPERTY(VisibleAnywhere, Category = "PerfectMotion")
	int32 MotionIndex = 0;

	/** Si > 0, G force idle/walk/run sans que le Tick écrase le clip. */
	UPROPERTY(VisibleAnywhere, Category = "PerfectMotion")
	float ForcedMotionSeconds = 0.f;

	UPROPERTY()
	TObjectPtr<UAnimSequence> IdleClip;

	UPROPERTY()
	TObjectPtr<UAnimSequence> WalkClip;

	UPROPERTY()
	TObjectPtr<UAnimSequence> RunClip;

	float MoveAxisForward = 0.f;
	float MoveAxisRight = 0.f;

	UPROPERTY()
	TObjectPtr<UAnimSequence> CurrentClip;
};
