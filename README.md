# Tablewild

A free, browser-based virtual tabletop. The first build runs on your computer with no account, paid services, or package installation.

## Run it

With Node.js installed, open this folder in a terminal and run `npm start`. Open [the tabletop](http://127.0.0.1:4173/) in your browser. Keep the terminal running while you play. Use the same browser and address to return to your saved table.

## Use the table

- **Campaigns.** Tablewild opens on the campaign home. Create a campaign, then open it in **GM mode** (full controls) or **Player mode** (a clean view for a second screen or stream — GM-only controls hidden). Each campaign keeps its own map, tokens, grid, and rolls, and autosaves as you play. Use **Campaigns** in the top bar to go back to the list. A table saved before campaigns existed becomes your first campaign automatically.
- **Maps.** Try the included Ashenwatch Ruins encounter or import a PNG, JPEG, WebP, GIF, or AVIF, up to 32 MB. Drag an empty part of the map to pan, scroll or pinch to zoom, and press **F** to fit the map.
- **Grid.** Open **Grid → Adjust on map**. Drag the highlighted square by its center to shift the grid, or pull a corner to resize it. Choose **Done** to save the adjustment. For a measured alignment, choose **Align to two points**, click two intersections on the same row or column, and enter how many squares separate them. You can also enter the cell size and offsets manually, adjust opacity, and toggle grid visibility and snapping independently.
- **Tokens.** Add a named token with a size, color, and optional portrait. Drag it to move it or use the arrow keys on a focused token. Open the **Tokens** panel to locate, edit, or delete it.
- **Dice.** Roll common dice with one click or enter expressions such as `2d6 + d4 - 1`. Choose advantage or disadvantage for a single D20 roll. The last 40 rolls stay in history.
- **Saves.** The current table autosaves in your browser. **Save backup** downloads a portable `.vtt` file with your map, tokens, grid settings, and rolls. **Open table** restores one.

Everything runs locally in one browser — campaigns live in your browser's storage, and **Save backup** files are how you move a table between machines. The board, roller, and storage are separate modules so the tabletop can grow without replacing the current workflow.
