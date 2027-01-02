' Lance garde-accueil.ps1 sans aucune fenetre (tache planifiee " Workshop - Accueil "). Fichier ASCII seulement.
Set fso = CreateObject("Scripting.FileSystemObject")
ici = fso.GetParentFolderName(WScript.ScriptFullName)
CreateObject("WScript.Shell").Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & ici & "\garde-accueil.ps1""", 0, True
