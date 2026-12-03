# Tablewild

A free, browser-based virtual tabletop. The first build runs on your computer with no account, paid services, or package installation.

## Run it

With Node.js installed, open this folder in a terminal and run `npm start`. Open [the tabletop](http://127.0.0.1:4173/) in your browser. Keep the terminal running while you play. Use the same browser and address to return to your saved table.

## Use the table

- **Campaigns.** The home page lists your campaigns. Pick **GM mode** or **Player mode** on any campaign card. Use **New campaign** to start with a blank table. The previous saved table appears as your first campaign.
- **GM and Player.** The GM imports maps, aligns the grid, manages tokens, and controls which tokens players see and move. The Player view follows the same campaign and has its own dice history. **Player view** in the GM toolbar opens a second tab for the same campaign.
- **Maps.** Try the included Ashenwatch Ruins encounter or import a PNG, JPEG, WebP, GIF, or AVIF, up to 32 MB. Drag an empty part of the map to pan, scroll or pinch to zoom, and press **F** to fit the map.
- **Grid.** Open **Grid → Adjust on map**. Drag the highlighted square by its center to shift the grid, or pull a corner to resize it. Choose **Done** to save the adjustment. For a measured alignment, choose **Align to two points**, click two intersections on the same row or column, and enter how many squares separate them. You can also enter the cell size and offsets manually, adjust opacity, and toggle grid visibility and snapping independently.
- **Ruler.** Press **R** or select the ruler in the map toolbar. Choose a line, circle, cone, square, rectangle, beam, or ring, then drag on the map. Circles show the radius of a sphere or cylinder on the map. **Snap to grid** places ruler points on square corners, edge midpoints, and centers. Measurements use 5 feet per grid square and are visible in your view. Use **Clear** to remove the current measurement or **Esc** to exit.
- **Tokens.** Add a named token with a size, color, and optional portrait. Drag it to move it or use the arrow keys on a focused token. Open the **Tokens** panel to locate, edit, or delete it.
- **Dice.** Roll common dice with one click or enter expressions such as `2d6 + d4 - 1`. Choose advantage or disadvantage for a single D20 roll. The last 40 rolls stay in history.
- **Saves.** Each campaign autosaves in your browser. In GM mode, **Save backup** downloads a portable `.vtt` file with your map, tokens, grid settings, and rolls. **Open backup** restores it into the current campaign.

## Play online

In **GM mode**, open **Go live** and add each player by name. Edit a token and choose the player under **Controlled by**. Start the room, choose each player under **Invite as**, and send them their own link. Players can move their assigned tokens, and the GM can move every token. The spectator invite is view-only. **End room** closes the session and invalidates its invites.

The frontend can be served by GitHub Pages. When hosting the GM view on localhost, enter the published Tablewild URL in the invite dialog so the link opens from another device. The hosted room syncs the current scene, grid, and token movement. Dice histories remain local to each view.
