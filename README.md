# NARNIA — Your Magical Wardrobe

NARNIA is a static, multi-page frontend prototype for exploring a digital wardrobe, planning outfits and reviewing wear history. It uses HTML5, CSS3 and vanilla JavaScript. No installation, server or build step is required.

## Open the prototype

Open [frontend/index.html](frontend/index.html) in a modern browser. Select **Login** to explore the dashboard. You can leave the fields blank. **Subscribe** opens registration and then the empty wardrobe. The password recovery links demonstrate navigation only. Avoid entering real credentials.

Use the left sidebar to move between screens. On smaller displays, open it with the menu button. Escape closes the drawer or an open dialog. **Log Out** returns to the entry page.

| Preview | File or URL relative to this folder |
| --- | --- |
| Existing wardrobe | `frontend/pages/home.html` |
| Empty wardrobe | `frontend/pages/home.html?view=empty` |
| Admin, opened directly | `frontend/pages/admin.html` |
| Outfit builder | `frontend/pages/my-closet.html#look` |
| Three example looks | `frontend/pages/recommendation.html` |
| Loading design | `frontend/pages/recommendation.html?view=loading` |
| Empty and insufficient wardrobe messages | Append `?view=empty` or `?view=insufficient` to the recommendation page |

Append query strings in the browser address bar after opening the HTML file.

## Files

- `frontend/index.html` and `frontend/pages/` contain the 12 screens.
- `frontend/css/` holds global, layout, component and page styles.
- `frontend/js/` contains navigation, shared controls and page interactions.
- `frontend/assets/images/` contains the botanical accent, three clothing images from the supplied Excalidraw file and local SVG examples. Icons are inline SVG. Typography uses system fonts.

## What the preview demonstrates

Select a local photo to review the original image. Approve keeps it visible on the page. Retake picture reopens the file picker. Save Item navigates to the static closet. Click a clothing card for details. Build a Look opens four slots with two choices each.

In Statistics, **Style this item** opens a choice. **Us** carries the garment into all three Recommendation examples. **You** opens My Closet with the garment selected in My Look. The blazer and jacket use the Tops slot. The link carries a sample item ID without saving wardrobe data.

Swatches, seasons, hearts, worn controls, preferences and outfit selections are temporary. Category, date and period controls leave example cards and counts unchanged. The recommendation arrows cycle through fixed examples. No data is submitted or stored. Camera capture, saving looks, recommendation generation, replacement, email delivery and administrator actions are unavailable.

## Future integration

The planned AWS design uses S3 and CloudFront for static delivery, a separate private S3 bucket for photos, Cognito for identity, API Gateway and Lambda for operations, DynamoDB for records and Bedrock for recommendations. CloudWatch and SAM or CloudFormation are planned for monitoring and deployment. No cloud services are configured in this prototype.
