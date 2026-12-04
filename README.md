# Tablewild

A free, browser-based virtual tabletop. The first build runs on your computer with no account, paid services, or package installation.

## Run it

With Node.js installed, open this folder in a terminal and run `npm start`. Open [the tabletop](http://127.0.0.1:4173/) in your browser. Keep the terminal running while you play. Use the same browser and address to return to your saved table.

## Use the table

- **Campaigns.** The home page lists your campaigns. Pick **GM mode** or **Player mode** on any campaign card. Use **New campaign** to start with a blank table. The previous saved table appears as your first campaign.
- **GM and Player.** The GM imports maps, aligns the grid, manages tokens, and controls which tokens players see and move. The Player view follows the same campaign and has its own dice history. **Player view** in the GM toolbar opens a second tab for the same campaign.
- **Scenes.** In GM mode, open **Scenes** and select a scene. Choose **Edit scene** to rename it or replace its map, or **Delete scene** to remove it after confirming. If you delete the active scene, the next available scene opens. If you delete the only scene, a new blank scene opens.
- **Maps.** Try the included Ashenwatch Ruins encounter or import a PNG, JPEG, WebP, GIF, or AVIF, up to 32 MB. Drag an empty part of the map to pan, scroll or pinch to zoom, and press **F** to fit the map.
- **Grid.** Open **Grid → Adjust on map**. Drag the highlighted square by its center to shift the grid, or pull a corner to resize it. Choose **Done** to save the adjustment. For a measured alignment, choose **Align to two points**, click two intersections on the same row or column, and enter how many squares separate them. You can also enter the cell size and offsets manually, adjust opacity, and toggle grid visibility and snapping independently.
- **Grid shaping.** In GM mode, open **Grid → Shape on map**. Click, tap, or drag across squares to erase their grid lines. Choose **Restore** to paint those squares back, then **Done** to save. With the map focused, use the arrow keys to move the brush and **Space** to apply it. The erased squares are saved per scene and included in backups. When snapping is enabled, it uses the underlying grid.
- **Ruler.** Press **R** or select the ruler in the map toolbar. Drag to measure a line, circle, cone, square, rectangle, beam, or ring. Choose **Route** and click or tap each point to measure the total distance around corners. Use **Undo** to remove the last route point. Circles show the radius of a sphere or cylinder on the map. **Snap to grid** places ruler points on square corners, edge midpoints, and centers. Measurements use 5 feet per grid square and are visible in your view. Use **Clear** to remove the current measurement or **Esc** to exit.
- **Tokens.** Add a named token with a size, color, and optional portrait. Drag it to move it or use the arrow keys on a focused token. Open the **Tokens** panel to locate, edit, or delete it.
- **Character sheets.** In GM mode, open **Characters** to create a D&D 5e sheet or choose **Import PDF**. Use a saved, filled-in AcroForm such as [Wizards’ 2014 fillable sheet](https://www.dndbeyond.com/resources/1779-d-d-character-sheets). Tablewild reads the form fields locally and opens an editable copy. Scans and flattened printouts need manual entry. Roll from an ability, saving throw, or skill. To open a sheet from the board, choose it in a token’s **Character sheet** field, then double-click the token or use **Open sheet** in the Tokens panel. Assign an **Owner** to grant a named live player access. Sheets and token links are included in campaign backups.
- **Handouts.** In GM mode, open **Handouts → New handout** and add text, an image, or both. Open it from the list or drag it from the list onto the map to open it there. Move the floating window by its title bar, or focus the bar and use the arrow keys. Handouts start as **GM only**. Choose **Share** to add one to the players’ Handouts panel, or **Unshare** to remove it from their view. Handouts belong to the campaign and are included in its backups.
- **Dice.** Roll common dice with one click or enter expressions such as `2d6 + d4 - 1`. Choose advantage or disadvantage for a single D20 roll. The last 40 rolls stay in history.
- **Saves.** Each campaign autosaves in your browser. In GM mode, **Save backup** downloads a portable `.vtt` file with your map, tokens, grid settings, and rolls. **Open backup** restores it into the current campaign.

## Play online

In **GM mode**, open **Go live** and add each player by name. Edit a token and choose the player under **Controlled by**. Start the room, choose each player under **Invite as**, and send them their own link. Players can move their assigned tokens, and the GM can move every token. The spectator invite is view-only. **End room** closes the session and invalidates its invites.

The frontend can be served by GitHub Pages. When hosting the GM view on localhost, enter the published Tablewild URL in the invite dialog so the link opens from another device. The hosted room syncs the current scene, grid, token movement, and shared handouts. Dice histories remain local to each view.
