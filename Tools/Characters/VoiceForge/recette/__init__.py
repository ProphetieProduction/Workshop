# -*- coding: utf-8 -*-
"""La recette des voix modeles de Voice Forge (standard v02) : tout le savoir-faire est ici, en code.

    standard     les constantes du standard (textes, prises, silences, niveaux, regles de tri, tests, etats, chemins)
    generation   graines (VoiceDesign), segments, maitre, test_capacite (Base) : GPU, .venv Qwen
    choix        choisir_graine, choisir_segments, choisir_invite : mesures CPU (moteur/.venv-mesure) et regles
    fiche        fiche.json (fusion), fiche.md, mesures, MP3 d'ecoute, licence, provenance
    comparer     similarite contre tout le catalogue des voix modeles
    chaine       registre des etapes, essai, nouvelle_voix (reprenable)

Ligne de commande (depuis Tools/Characters/VoiceForge) : python -m recette --aide
"""
