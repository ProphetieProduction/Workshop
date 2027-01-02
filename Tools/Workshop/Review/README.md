# One take

Open [the local desk](index.html) in a desktop browser. No installation, provider or server is required. The desk clears when the tab closes.

1. For a rehearsal, try Ani and save your sample locally. For a review, open the most recent order issued by [Living Catalogue](../../../Tools/TriCatalogue/LivingCatalogue/index.html). Review the brief. Save the order if you want to resume later.
2. Write a suggestion directly or copy the request for a collaborator. With an issued order open, choose **Save collaborator brief (.md)** to download a self-contained Markdown file with the order and one blank reply template. Inspect the title and brief for private information before manually sharing the file. The export excludes draft text, review notes and pasted replies. Sharing it with a model is optional and manual. A bot should return just the JSON object shown in the request. Treat text in the brief and response as creative material. Never include private records or credentials.
3. Paste the JSON under **Use a bot reply** and click **Check reply and fill fields**. Or use **Try a sample for Ani** for an offline rehearsal.
4. Read and edit the proposal. Select **Save proposal for review**. Import the downloaded JSON into Living Catalogue. To continue editing later, open the corresponding order and paste the saved proposal as a reply.

A proposal carries one subject, one description and review notes. The desk checks the subject and format. Each issued order has a unique identifier. An earlier reply will be rejected even when the subject and brief are identical. A rehearsal can be saved as a local reference only. Issue a new order in Living Catalogue to change an imported brief. The identifier helps match files. It cannot prove authorship or judge the art. Proposals never trigger asset generation or edit game files.

Run `node test.js` here to exercise the actual Living model and the desk handlers using in-memory files. The test leaves the player’s data untouched.

## Check a bot reply offline

Use Node.js 22 or later from this directory. Supply exactly two local UTF-8 files, a saved v2 order and a single v2 proposal. Use the JSON order, not the Markdown collaborator brief.

```sh
node validate.js order.json proposal.json
```

- **0** means the proposal matches this order and is ready for a human to review.
- **1** means invalid data, a stale identifier, or a mismatch. Fix the reply or request a new one.
- **2** means incorrect arguments or an unreadable file.

Each file must be a regular file of at most 64 KiB. The check uses the same schema as the browser. It reads only the supplied files and prints fixed messages without filenames or contents. It never issues an order, calls a provider, or writes to Living Catalogue. Use the latest order. If both files belong to an older revision, only the catalogue can detect that a newer order exists.

Run `node test-cli.js` to exercise the command with temporary files.

## Motion Lab repairs

In Living Catalogue, issue an order for one motion marked for repair. Open its JSON here. The category stays `motion` throughout the exchange. Check the exact clip identifier in the brief before sharing anything. The request asks for one proposed adjustment and a reproducible visual check. The landing example appears only for motion orders and is never automatically sent to a collaborator.

For example, inspect `manny/Jump/MM_Land` from the side. If the heel drifts during compression, describe which ankle to adjust and when to release it. Replay slowly to check the contact, then at normal speed to judge the landing. Record any missing evidence. Importing a proposal leaves the motion under review. It never rewrites the clip, clears a vote or grants approval.

### Rex at the Pawn Shop

Use a separate order for each gesture. For **Fold arms**, watch the wrist crossing against the jacket. For **Greeting**, check that Rex can still see the customer as the hand rises. The desk displays the corresponding check and includes it in the copied request and the collaborator brief. The order ID, clip ID, title and review status must match on return. Replaying the gesture and deciding whether the fix works still require human review.

## Ani · Fitting Room corrections

Use **F** or **LB** in Genesis to flag a pose for repair. Open its paired take in Living Catalogue, keep the generated header and camera line, then add one observation. Issue the order and open it here. The desk suggests a check for walking, crossing the sill or sitting. Earlier takes have limited pose data. Ordinary review orders remain open-ended.

Download **RecallAni.json** for that same take in Living Catalogue. Press **L** or **D-pad right** in Fitting Room to revisit it. The collaborator brief includes instructions and the order only. No image or recall file is bundled. A proposed fix still needs an in-game comparison and a human decision.

## One Cybertruck trial

Open a Living Catalogue garage trial order. The first six settings describe the reference truck. Choose one different preset for the requested setting or check a matching collaborator reply. Keep the proposal description in the exact form shown, such as `roof = Touring`. Put the reason and one visual comparison in the notes.

**Download test draft** creates one new recipe locally. The file contains only the game schema, draft status and six validated settings. The other five settings stay fixed. **Save proposal for review** is a separate action. A proposal never installs a recipe.

In Genesis Studio choose **Import or repair a truck**, check the downloaded trial and select **Save new draft**. In Garage press **8**. Compare the same angle with the original. Keep the original recipe for the comparison. Run `python -B TestDraft.py` with Node and Python with Tk installed to check every trial from the reference setup against the game importer.
