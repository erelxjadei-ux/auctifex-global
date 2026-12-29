// AUCTIFEX Clips: the style menus (W.F 109). Looks, transitions, motion effects and caption styles.
// Every item is a named ffmpeg recipe, so the app and the AI only ever send a name such as "retro".
// Keep the ids in step with fxmenu.js in the app (the tests check this).
"use strict";

const STRENGTH = { light: 0.45, normal: 0.75, strong: 1 };

// ---- Looks: colour styles. `g` is a filter chain; "@1", "@2" are replaced by unique labels ----
const LOOKS = [
  { id: "retro", name: "Retro", desc: "Faded colours, a warm tint and light film grain, like an old photo.", g: "curves=preset=vintage,curves=all='0/0.07 0.5/0.5 1/0.94',colorbalance=rs=.06:bs=-.06,eq=saturation=0.8:contrast=0.95,noise=alls=10:allf=t" },
  { id: "earthy", name: "Earthy", desc: "Warm browns and greens. Soft and natural.", g: "curves=red='0/0.05 1/1':green='0/0.02 1/0.94':blue='0/0 1/0.76',eq=saturation=0.8:contrast=1.05" },
  { id: "golden", name: "Golden hour", desc: "A sunset glow with warm gold highlights.", g: "colorbalance=rs=.22:bs=-.3:rm=.2:bm=-.24:rh=.24:gh=.1:bh=-.34,eq=brightness=0.04:saturation=1.1" },
  { id: "dream", name: "Soft dream", desc: "A gentle glow with lifted shadows and a pastel feel.", g: "split=2[@1][@2];[@2]gblur=sigma=14,eq=brightness=0.06[@3];[@1][@3]blend=all_mode=screen:all_opacity=0.5,eq=saturation=0.92:contrast=0.94" },
  { id: "pastel", name: "Pastel", desc: "Light, muted colours with a soft look.", g: "eq=saturation=0.75:contrast=0.88:brightness=0.07,colorbalance=bm=.04:rs=.02" },
  { id: "bright", name: "Bright and clean", desc: "Light, crisp and lively. Good for products and food.", g: "eq=brightness=0.07:contrast=1.1:saturation=1.3,unsharp=5:5:0.7:5:5:0" },
  { id: "vivid", name: "Vivid pop", desc: "Strong, rich colours that stand out in a feed.", g: "eq=saturation=1.55:contrast=1.12" },
  { id: "fresh", name: "Fresh", desc: "Bright greens and sky blues, like a summer day.", g: "curves=red='0/0 1/0.88':green='0/0.03 1/1':blue='0/0.03 1/0.95',eq=saturation=1.35:brightness=0.04:contrast=1.04" },
  { id: "cinematic", name: "Cinematic", desc: "A blue and orange tone with soft dark edges, like a film.", g: "curves=red='0/0 0.5/0.46 1/1':green='0/0.02 0.5/0.5 1/0.96':blue='0/0.1 0.5/0.56 1/0.86',eq=contrast=1.14:saturation=0.95,vignette=angle=PI/5" },
  { id: "moody", name: "Moody dark", desc: "Deep shadows and low colour. Serious and dramatic.", g: "eq=contrast=1.18:brightness=-0.07:saturation=0.7:gamma=0.9,vignette=angle=PI/4" },
  { id: "cool", name: "Cool blue", desc: "A cold, clean tone for tech and night scenes.", g: "curves=red='0/0 1/0.76':green='0/0 1/0.94':blue='0/0.08 1/1',eq=saturation=0.95:contrast=1.06" },
  { id: "neon", name: "Neon night", desc: "Deep blacks with glowing pink and blue.", g: "curves=red='0/0.06 0.5/0.64 1/1':green='0/0 0.5/0.36 1/0.88':blue='0/0.09 0.5/0.64 1/1',eq=contrast=1.25:saturation=1.6:brightness=-0.05" },
  { id: "vhs", name: "VHS tape", desc: "Soft edges, colour bleed and noise, like an old tape.", g: "gblur=sigma=0.9,noise=alls=16:allf=t+u,eq=saturation=1.15:contrast=0.92,rgbashift=rh=3:bh=-3" },
  { id: "matte", name: "Faded matte", desc: "Flat, washed-out blacks. A trendy film look.", g: "curves=all='0/0.1 0.5/0.52 1/0.92',eq=saturation=0.85" },
  { id: "polaroid", name: "Polaroid", desc: "Warm and slightly faded, with soft contrast.", g: "colorbalance=rs=.1:bs=-.1:rm=.08:bm=-.08,curves=all='0/0.07 0.5/0.53 1/0.95',eq=saturation=0.9:contrast=0.96,vignette=angle=PI/7" },
  { id: "bw", name: "Black and white", desc: "Classic mono with good contrast.", g: "hue=s=0,eq=contrast=1.1", def: "strong" },
  { id: "noir", name: "Noir", desc: "Harsh black and white. Very dark and dramatic.", g: "hue=s=0,eq=contrast=1.45:brightness=-0.06:gamma=0.85,vignette=angle=PI/4", def: "strong" },
  { id: "sepia", name: "Sepia", desc: "A brown, old-time photograph tone.", g: "colorchannelmixer=.393:.769:.189:0:.349:.686:.168:0:.272:.534:.131", def: "strong" }
];

// ---- Transitions between two photos (x = the ffmpeg xfade name; null means a plain cut) ----
const TRANSITIONS = [
  { id: "fade", name: "Fade", desc: "One photo melts into the next.", x: "fade" },
  { id: "fadeblack", name: "Fade to black", desc: "Dips to black, then the next photo.", x: "fadeblack" },
  { id: "fadewhite", name: "Fade to white", desc: "A bright flash into the next photo.", x: "fadewhite" },
  { id: "dissolve", name: "Dissolve", desc: "A grainy dissolve.", x: "dissolve" },
  { id: "slideleft", name: "Slide left", desc: "The next photo slides in from the right.", x: "slideleft" },
  { id: "slideright", name: "Slide right", desc: "The next photo slides in from the left.", x: "slideright" },
  { id: "slideup", name: "Slide up", desc: "The next photo slides up from the bottom.", x: "slideup" },
  { id: "slidedown", name: "Slide down", desc: "The next photo slides down from the top.", x: "slidedown" },
  { id: "wipe", name: "Wipe", desc: "The next photo sweeps across with a hard edge.", x: "wipeleft" },
  { id: "sweep", name: "Soft sweep", desc: "A sweep with a soft edge.", x: "smoothleft" },
  { id: "circleopen", name: "Circle open", desc: "The next photo grows from the centre.", x: "circleopen" },
  { id: "circleclose", name: "Circle close", desc: "The old photo shrinks into the centre.", x: "circleclose" },
  { id: "radial", name: "Clock wipe", desc: "A clock-style sweep to the next photo.", x: "radial" },
  { id: "zoomin", name: "Zoom in", desc: "Zooms into the next photo.", x: "zoomin" },
  { id: "pixelize", name: "Pixelise", desc: "Blocks dissolve into the next photo.", x: "pixelize" },
  { id: "blur", name: "Blur swap", desc: "Blurs out, then back in on the next photo.", x: "hblur" },
  { id: "squeeze", name: "Squeeze", desc: "The photo squeezes away.", x: "squeezev" },
  { id: "cut", name: "Quick cut", desc: "An instant cut with no effect.", x: null },
  { id: "mix", name: "Auto mix", desc: "A different transition each time.", x: "mix" }
];
const MIX_ORDER = ["fade", "slideleft", "circleopen", "wipe", "zoomin", "dissolve", "slideup", "sweep", "fadeblack", "radial"];

// ---- Motion effects on each photo (video: true means it also works on moving video) ----
const MOTIONS = [
  { id: "none", name: "Still", desc: "The photo stays still.", video: true },
  { id: "zoomin", name: "Zoom in", desc: "A slow push towards the centre.", video: true },
  { id: "zoomout", name: "Zoom out", desc: "A slow pull back.", video: true },
  { id: "panleft", name: "Pan left", desc: "The camera glides to the left." },
  { id: "panright", name: "Pan right", desc: "The camera glides to the right." },
  { id: "panup", name: "Pan up", desc: "The camera glides upwards." },
  { id: "pandown", name: "Pan down", desc: "The camera glides downwards." },
  { id: "drift", name: "Diagonal drift", desc: "A slow glide across a corner." },
  { id: "handheld", name: "Handheld", desc: "A gentle camera-shake feel.", video: true },
  { id: "pulse", name: "Pulse", desc: "A soft zoom beat, like a heartbeat.", video: true },
  { id: "blurreveal", name: "Blur reveal", desc: "Starts blurry, then sharpens.", video: true },
  { id: "flash", name: "Flash", desc: "A short white flash at the start.", video: true },
  { id: "glitch", name: "Glitch", desc: "Quick colour-split flickers.", video: true },
  { id: "flicker", name: "Film flicker", desc: "Old-film brightness flicker with grain.", video: true },
  { id: "vignette", name: "Vignette focus", desc: "Dark edges that draw the eye in.", video: true },
  { id: "tilt", name: "Slow tilt", desc: "A slight rotation while it zooms." },
  { id: "bars", name: "Cinema bars", desc: "Black bars top and bottom, like a movie.", video: true },
  { id: "auto", name: "Auto mix", desc: "A different zoom or pan on each photo." }
];
const AUTO_ORDER = ["zoomin", "panleft", "zoomout", "panright", "drift", "panup", "zoomin", "pandown"];

// ---- Caption styles (ASS styles). Fonts: DejaVu and Liberation are installed in the Dockerfile ----
const CAPTION_STYLES = [
  { id: "bold", name: "Bold", desc: "Big white text with a dark outline. Easy to read on any photo.", font: "DejaVu Sans", bold: 1, italic: 0, size: 1, outline: 4, box: false, upper: false },
  { id: "clean", name: "Clean", desc: "Smaller, light text with a soft shadow. Quiet and modern.", font: "Liberation Sans", bold: 0, italic: 0, size: 0.85, outline: 2, box: false, upper: false },
  { id: "boxed", name: "Boxed", desc: "White text on a dark box. Reads well on busy photos.", font: "DejaVu Sans", bold: 1, italic: 0, size: 0.9, outline: 0, box: true, upper: false },
  { id: "elegant", name: "Elegant", desc: "A classic italic serif. Good for weddings and fashion.", font: "Liberation Serif", bold: 0, italic: 1, size: 1.05, outline: 3, box: false, upper: false },
  { id: "loud", name: "Loud", desc: "Tall capital letters. Good for sales and announcements.", font: "Liberation Sans Narrow", bold: 1, italic: 0, size: 1.2, outline: 4, box: false, upper: true }
];
const CAPTION_POS = { top: 8, middle: 5, bottom: 2 };

const SIZES = { vertical: [720, 1280], square: [720, 720], wide: [1280, 720] };

const byId = list => Object.fromEntries(list.map(x => [x.id, x]));
const LOOK_BY = byId(LOOKS), TRANS_BY = byId(TRANSITIONS), MOTION_BY = byId(MOTIONS), CAP_BY = byId(CAPTION_STYLES);

// Anything that is not on a menu (or that this server's ffmpeg cannot do) quietly becomes the safe default
const broken = new Set();
const ok = (kind, id) => !broken.has(kind + ":" + id);
function pick(map, kind, id, fallback) { return map[id] && ok(kind, id) ? id : fallback; }

// Wraps a colour chain so its strength can be Light, Normal or Strong (a blend of the original and the styled picture)
function lookGraph(id, strength, inL, outL, tag) {
  const look = LOOK_BY[id];
  if (!look || !ok("look", id)) return "[" + inL + "]null[" + outL + "]";
  const k = STRENGTH[strength] || STRENGTH[look.def || "normal"];
  const chain = look.g.replace(/@(\d)/g, (m, n) => tag + "_" + n);
  if (k >= 1) return "[" + inL + "]" + chain + "[" + outL + "]";
  return "[" + inL + "]split=2[" + tag + "_o][" + tag + "_s];[" + tag + "_s]" + chain + "[" + tag + "_c];[" + tag + "_o][" + tag + "_c]blend=all_mode=normal:all_opacity=" + k + "[" + outL + "]";
}

// ---- Motion for one still photo ----
// The input is the photo scaled to cover 2x the output size (so slow zooms stay sharp); the output is W x H at `fps`.
function stillMotion(id, i, S, W, H, fps, inL, outL, tag) {
  if (id === "auto") id = AUTO_ORDER[i % AUTO_ORDER.length];
  if (!MOTION_BY[id] || !ok("motion", id)) id = "zoomin";
  const N = Math.max(2, Math.round(S * fps)), s = W + "x" + H;
  const zp = (z, x, y) => "zoompan=z='" + z + "':x='" + x + "':y='" + y + "':d=1:s=" + s + ":fps=" + fps;
  const cx = "iw/2-(iw/zoom/2)", cy = "ih/2-(ih/zoom/2)";
  const zin = "1+0.16*on/" + N;
  let g;
  switch (id) {
    case "none": g = zp("1", cx, cy); break;
    case "zoomin": g = zp(zin, cx, cy); break;
    case "zoomout": g = zp("1.16-0.16*on/" + N, cx, cy); break;
    case "panleft": g = zp("1.18", "(iw-iw/zoom)*(1-on/" + N + ")", cy); break;
    case "panright": g = zp("1.18", "(iw-iw/zoom)*on/" + N, cy); break;
    case "panup": g = zp("1.18", cx, "(ih-ih/zoom)*(1-on/" + N + ")"); break;
    case "pandown": g = zp("1.18", cx, "(ih-ih/zoom)*on/" + N); break;
    case "drift": g = zp("1.2", "(iw-iw/zoom)*on/" + N, "(ih-ih/zoom)*on/" + N); break;
    case "handheld": g = zp("1.1", cx + "+sin(on*0.45)*iw*0.012", cy + "+cos(on*0.37)*ih*0.012"); break;
    case "pulse": g = zp("1.05+0.05*pow(sin(on*PI/20),2)", cx, cy); break;
    case "tilt": g = "rotate=a='-0.035+0.07*t/" + S + "':ow=iw:oh=ih:c=black@0," + zp("1.3-0.1*on/" + N, cx, cy); break;
    case "blurreveal": g = zp(zin, cx, cy) + ",split=2[" + tag + "_a][" + tag + "_b];[" + tag + "_b]gblur=sigma=16[" + tag + "_c];[" + tag + "_a][" + tag + "_c]blend=all_expr='A*min(1,T/1.1)+B*(1-min(1,T/1.1))'"; break;
    case "flash": g = zp(zin, cx, cy) + ",eq=brightness='max(0,0.9*(1-t/0.3))':eval=frame"; break;
    case "glitch": g = zp("1.04", cx, cy) + ",rgbashift=rh=14:bh=-14:gv=8:enable='lt(mod(t,1.3),0.14)'"; break;
    case "flicker": g = zp(zin, cx, cy) + ",eq=brightness='0.05*sin(t*43)+0.03*sin(t*17)':eval=frame,noise=alls=14:allf=t"; break;
    case "vignette": g = zp(zin, cx, cy) + ",vignette=angle=PI/3"; break;
    case "bars": g = zp(zin, cx, cy) + ",drawbox=x=0:y=0:w=iw:h=ih*0.12:color=black:t=fill,drawbox=x=0:y=ih*0.88:w=iw:h=ih*0.12:color=black:t=fill"; break;
    default: g = zp(zin, cx, cy);
  }
  return "[" + inL + "]" + g + "[" + outL + "]";
}

// ---- Motion for a piece of real video (only the ones marked video: true) ----
// The input is already W x H. Returns a chain for -vf or a graph piece.
function videoMotion(id, dur, W, H, inL, outL, tag) {
  if (!MOTION_BY[id] || !MOTION_BY[id].video || !ok("motion", id) || id === "none") return "[" + inL + "]null[" + outL + "]";
  const s = W + "x" + H, N = Math.max(2, Math.round(dur * 25));
  const big = "[" + inL + "]scale=" + W * 2 + ":" + H * 2 + ":flags=bilinear,";
  const zp = (z, x, y) => "zoompan=z='" + z + "':x='" + x + "':y='" + y + "':d=1:s=" + s + ":fps=25";
  const cx = "iw/2-(iw/zoom/2)", cy = "ih/2-(ih/zoom/2)";
  switch (id) {
    case "zoomin": return big + zp("1+0.12*on/" + N, cx, cy) + "[" + outL + "]";
    case "zoomout": return big + zp("1.12-0.12*on/" + N, cx, cy) + "[" + outL + "]";
    case "handheld": return big + zp("1.06", cx + "+sin(on*0.45)*iw*0.01", cy + "+cos(on*0.37)*ih*0.01") + "[" + outL + "]";
    case "pulse": return big + zp("1.03+0.04*pow(sin(on*PI/20),2)", cx, cy) + "[" + outL + "]";
    case "blurreveal": return "[" + inL + "]split=2[" + tag + "_a][" + tag + "_b];[" + tag + "_b]gblur=sigma=16[" + tag + "_c];[" + tag + "_a][" + tag + "_c]blend=all_expr='A*min(1,T/1.1)+B*(1-min(1,T/1.1))'[" + outL + "]";
    case "flash": return "[" + inL + "]eq=brightness='max(0,0.9*(1-t/0.3))':eval=frame[" + outL + "]";
    case "glitch": return "[" + inL + "]rgbashift=rh=14:bh=-14:gv=8:enable='lt(mod(t,1.3),0.14)'[" + outL + "]";
    case "flicker": return "[" + inL + "]eq=brightness='0.05*sin(t*43)+0.03*sin(t*17)':eval=frame,noise=alls=14:allf=t[" + outL + "]";
    case "vignette": return "[" + inL + "]vignette=angle=PI/3[" + outL + "]";
    case "bars": return "[" + inL + "]drawbox=x=0:y=0:w=iw:h=ih*0.12:color=black:t=fill,drawbox=x=0:y=ih*0.88:w=iw:h=ih*0.12:color=black:t=fill[" + outL + "]";
    default: return "[" + inL + "]null[" + outL + "]";
  }
}

// The transition name to use for join number k (0 based)
function transitionFor(id, k) {
  if (!TRANS_BY[id]) id = "fade";
  if (id === "mix") id = MIX_ORDER[k % MIX_ORDER.length];
  if (!ok("transition", id)) id = "fade";
  return TRANS_BY[id].x === null ? null : TRANS_BY[id].x;
}

// ---- Self-test at start-up: this server's ffmpeg may be older than the one the recipes were written on ----
// Each item is tried on a tiny picture. Anything that fails is switched off and falls back to a safe default.
async function selfTest(runFfmpeg) {
  const tiny = (graph, extra = []) => runFfmpeg(["-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=s=160x90:r=25:d=1", ...extra, "-filter_complex", graph, "-map", "[o]", "-frames:v", "6", "-f", "null", "-"]);
  for (const l of LOOKS) { try { await tiny(lookGraph(l.id, "light", "0:v", "o", "t")); await tiny(lookGraph(l.id, "strong", "0:v", "o", "t")); } catch { broken.add("look:" + l.id); } }
  for (const m of MOTIONS) {
    if (m.id === "auto") continue;
    try { await tiny("[0:v]scale=320:180[b];" + stillMotion(m.id, 0, 1, 160, 90, 25, "b", "o", "t")); } catch { broken.add("motion:" + m.id); }
  }
  for (const t of TRANSITIONS) {
    if (!t.x || t.x === "mix") continue;
    try { await runFfmpeg(["-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=s=160x90:r=25:d=1", "-f", "lavfi", "-i", "testsrc2=s=160x90:r=25:d=1", "-filter_complex", "[0:v][1:v]xfade=transition=" + t.x + ":duration=0.4:offset=0.5[o]", "-map", "[o]", "-frames:v", "6", "-f", "null", "-"]); } catch { broken.add("transition:" + t.id); }
  }
  return [...broken];
}

module.exports = { STRENGTH, LOOKS, TRANSITIONS, MOTIONS, CAPTION_STYLES, CAPTION_POS, SIZES, LOOK_BY, TRANS_BY, MOTION_BY, CAP_BY, MIX_ORDER, lookGraph, stillMotion, videoMotion, transitionFor, selfTest, pick, broken };
