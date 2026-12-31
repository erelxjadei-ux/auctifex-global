// Makes ../fxmenu.js (the menus the app shows) from fx.js, so the ids always match the server.
// Run:  node clips-server/make-fxmenu.js
const fs = require("fs"), path = require("path"), fx = require("./fx");
const keep = list => list.map(x => { const o = { id: x.id, name: x.name, desc: x.desc }; if (x.group) o.group = x.group; if (x.video) o.video = true; if (x.label) o.label = x.label; return o; });
const menu = {
  looks: keep(fx.LOOKS), transitions: keep(fx.TRANSITIONS), motions: keep(fx.MOTIONS), effects: keep(fx.EFFECTS),
  openings: keep(fx.OPENINGS), endings: keep(fx.ENDINGS), videoFx: keep(fx.VIDEO_FX),
  captionStyles: keep(fx.CAPTION_STYLES), captionAnims: keep(fx.CAPTION_ANIMS), frames: keep(fx.FRAMES), counters: keep(fx.COUNTERS), collages: keep(fx.COLLAGES),
  speeds: fx.SPEEDS, captionPos: Object.keys(fx.CAPTION_POS), sizes: Object.keys(fx.SIZES)
};
fs.writeFileSync(path.join(__dirname, "..", "fxmenu.js"), "// AUCTIFEX style menus. Generated from clips-server/fx.js (node clips-server/make-fxmenu.js), so the ids always match the server.\nwindow.FXMENU = " + JSON.stringify(menu, null, 1) + ";\n");
console.log("fxmenu.js written:", Object.keys(menu).map(k => k + " " + menu[k].length).join(", "));
