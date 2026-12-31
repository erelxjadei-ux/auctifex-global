// AUCTIFEX Clips: the style menus and ffmpeg recipes (W.F 109, rebuilt in W.F 126).
// Every item is a named ffmpeg recipe, so the app and the AI only ever send a name such as "retro".
// Keep the ids in step with fxmenu.js in the app (run `node make-fxmenu.js` after changing a menu).
"use strict";

// How strong a look or effect is. A look is blended with the original (Light), shown in full (Normal) or pushed further (Strong).
const STRENGTH = { light: 0.6, normal: 1, strong: 1 };
const EFK = { light: 0.6, normal: 1, strong: 1.5 };       // size of movements and effects
const kOf = s => EFK[s] || 1;
const f2 = n => (Math.round(n * 100) / 100).toString();

// ---- Looks: colour styles. "@1", "@2" are replaced by unique labels ----
const LOOKS = [
  { id: "retro", name: "Retro film", desc: "Faded colours, a warm tint, film grain and soft dark corners, like an old photo.", g: "curves=preset=vintage,curves=all='0/0.09 0.5/0.5 1/0.92',colorbalance=rs=.08:bs=-.1:rm=.05,eq=saturation=0.78:contrast=0.95,noise=alls=10:allf=t,vignette=angle=PI/6" },
  { id: "earthy", name: "Earthy", desc: "Warm browns and greens. Soft and natural.", g: "curves=red='0/0.06 1/1':green='0/0.02 1/0.92':blue='0/0 1/0.7',eq=saturation=0.85:contrast=1.08" },
  { id: "golden", name: "Golden hour", desc: "A sunset glow with warm gold highlights.", g: "colorbalance=rs=.16:bs=-.24:rm=.14:bm=-.18:rh=.18:gh=.06:bh=-.26,eq=brightness=0.03:saturation=1.12:contrast=1.06" },
  { id: "dream", name: "Dreamy glow", desc: "A soft glow with lifted shadows and a pastel feel.", g: "format=gbrp,split=2[@1][@2];[@2]gblur=sigma=18,eq=brightness=0.08[@3];[@1][@3]blend=all_mode=screen:all_opacity=0.42,format=yuv420p,eq=saturation=0.9:contrast=0.93:brightness=0.01" },
  { id: "fresh", name: "Bright and fresh", desc: "Light, crisp and lively, with clean greens and blues. Good for products and food.", g: "eq=brightness=0.08:contrast=1.12:saturation=1.4,curves=green='0/0.02 1/1':blue='0/0.03 1/0.98',unsharp=5:5:0.8:5:5:0" },
  { id: "vivid", name: "Vivid pop", desc: "Strong, rich colours that stand out in a feed.", g: "eq=saturation=1.7:contrast=1.15" },
  { id: "cinematic", name: "Cinematic", desc: "A teal and orange film tone with dark edges.", g: "curves=red='0/0 0.5/0.44 1/1':green='0/0.02 0.5/0.5 1/0.95':blue='0/0.12 0.5/0.58 1/0.84',eq=contrast=1.18:saturation=0.95,vignette=angle=PI/5" },
  { id: "moody", name: "Moody dark", desc: "Deep shadows and low colour. Serious and dramatic.", g: "eq=contrast=1.22:brightness=-0.08:saturation=0.65:gamma=0.88,vignette=angle=PI/4" },
  { id: "neon", name: "Neon night", desc: "Deep blacks with glowing pink and blue.", g: "curves=red='0/0.06 0.5/0.66 1/1':green='0/0 0.5/0.34 1/0.86':blue='0/0.1 0.5/0.66 1/1',eq=contrast=1.28:saturation=1.7:brightness=-0.05" },
  { id: "vhs", name: "VHS tape", desc: "Soft edges, colour bleed and noise, like an old tape.", g: "gblur=sigma=1.1,noise=alls=20:allf=t+u,eq=saturation=1.2:contrast=0.92,rgbashift=rh=4:bh=-4" },
  { id: "matte", name: "Faded matte", desc: "Flat, washed-out blacks. A trendy film look.", g: "curves=all='0/0.17 0.5/0.53 1/0.87',colorbalance=bs=.05:rs=-.02,eq=saturation=0.75" },
  { id: "polaroid", name: "Polaroid", desc: "Warm and slightly faded, with soft contrast.", g: "colorbalance=rs=.12:bs=-.12:rm=.09:bm=-.09,curves=all='0/0.11 0.5/0.55 1/0.92',eq=saturation=0.88:contrast=0.94,noise=alls=7:allf=t,vignette=angle=PI/5" },
  { id: "bw", name: "Black and white", desc: "Classic mono with strong contrast.", g: "hue=s=0,eq=contrast=1.2:gamma=0.95" },
  { id: "sepia", name: "Sepia", desc: "A brown, old-time photograph tone.", g: "colorchannelmixer=.393:.769:.189:0:.349:.686:.168:0:.272:.534:.131,eq=contrast=1.08" }
];
// Older ids from earlier versions still work
const LOOK_ALIAS = { pastel: "dream", bright: "fresh", cool: "cinematic", noir: "bw" };

// ---- Transitions between two photos ----
// x: the ffmpeg xfade name (null = plain cut). d: how long it lasts. win: an extra effect laid over the joint.
const TRANSITIONS = [
  { id: "flash", group: "Trending", name: "Flash cut", desc: "A quick white flash hides the cut.", x: "fadewhite", d: 0.22 },
  { id: "whip", group: "Trending", name: "Whip pan", desc: "A fast swipe with motion blur.", x: "slideleft", d: 0.32, win: "hblur" },
  { id: "zoomblur", group: "Trending", name: "Zoom blur", desc: "Pushes in with a blur burst.", x: "zoomin", d: 0.42, win: "blur" },
  { id: "burn", group: "Trending", name: "Film burn", desc: "A warm orange burn sweeps over the cut.", x: "fadewhite", d: 0.55, win: "burn" },
  { id: "spin", group: "Trending", name: "Spin", desc: "The picture twirls into the next one.", x: "fade", d: 0.5, win: "spin" },
  { id: "shake", group: "Trending", name: "Shake cut", desc: "A short camera jolt on the cut.", x: "fade", d: 0.3, win: "shake" },
  { id: "punch", group: "Trending", name: "Speed punch", desc: "A fast zoom-in punch into the next photo.", x: "zoomin", d: 0.26, win: "blur" },
  { id: "rgb", group: "Glitch", name: "RGB glitch", desc: "The colours split apart for a split second.", x: "fade", d: 0.3, win: "rgb" },
  { id: "strobe", group: "Glitch", name: "Strobe", desc: "A few quick flickers between the photos.", x: "fade", d: 0.45, win: "strobe" },
  { id: "tear", group: "Glitch", name: "Digital tear", desc: "Thin slices of the picture shift sideways.", x: "hrslice", d: 0.4, win: "tear" },
  { id: "leak", group: "Light", name: "Light leak", desc: "A warm flare sweeps across.", x: "fade", d: 0.6, win: "leak" },
  { id: "dipwhite", group: "Light", name: "Dip to white", desc: "Brightens to white, then the next photo.", x: "fadewhite", d: 0.55 },
  { id: "glowfade", group: "Light", name: "Glow fade", desc: "A soft bloom while one photo fades into the next.", x: "fade", d: 0.6, win: "glow" },
  { id: "fade", group: "Basic", name: "Fade", desc: "One photo melts into the next.", x: "fade", d: 0.5 },
  { id: "dipblack", group: "Basic", name: "Dip to black", desc: "Darkens, then the next photo.", x: "fadeblack", d: 0.55 },
  { id: "dissolve", group: "Basic", name: "Dissolve", desc: "A grainy dissolve.", x: "dissolve", d: 0.5 },
  { id: "cut", group: "Basic", name: "Quick cut", desc: "An instant cut with no effect.", x: null, d: 0 },
  { id: "slideleft", group: "Slide and swipe", name: "Slide left", desc: "The next photo slides in from the right.", x: "slideleft", d: 0.38 },
  { id: "slideright", group: "Slide and swipe", name: "Slide right", desc: "The next photo slides in from the left.", x: "slideright", d: 0.38 },
  { id: "slideup", group: "Slide and swipe", name: "Slide up", desc: "The next photo slides up from the bottom.", x: "slideup", d: 0.38 },
  { id: "smooth", group: "Slide and swipe", name: "Smooth slide", desc: "A slide that eases in and out.", x: "smoothleft", d: 0.55 },
  { id: "splitopen", group: "Split and mask", name: "Split open", desc: "The photo opens from the middle like doors.", x: "horzopen", d: 0.5 },
  { id: "circleopen", group: "Split and mask", name: "Circle open", desc: "The next photo grows from the centre.", x: "circleopen", d: 0.5 },
  { id: "slices", group: "Split and mask", name: "Slices", desc: "Stripes of the next photo sweep in.", x: "hlslice", d: 0.5 },
  { id: "corner", group: "Split and mask", name: "Corner wipe", desc: "A diagonal sweep from a corner.", x: "wipetl", d: 0.5 },
  { id: "wipe", group: "Split and mask", name: "Wipe", desc: "A hard-edged sweep across.", x: "wipeleft", d: 0.38 },
  { id: "mix", group: "Auto", name: "Auto mix", desc: "A different trending transition each time.", x: "mix", d: 0.4 }
];
const TRANS_ALIAS = { fadeblack: "dipblack", fadewhite: "dipwhite", slidedown: "slideup", sweep: "smooth", circleclose: "circleopen", radial: "corner", zoomin: "punch", pixelize: "dissolve", blur: "whip", squeeze: "splitopen" };
const MIX_ORDER = ["whip", "flash", "slideleft", "zoomblur", "circleopen", "rgb", "slideup", "leak", "punch", "splitopen", "slices", "burn", "smooth", "wipe"];

// ---- Camera movement on each photo (video: true means it also works on moving video) ----
const MOTIONS = [
  { id: "none", group: "Movement", name: "Still", desc: "The photo stays still.", video: true },
  { id: "zoomin", group: "Movement", name: "Slow zoom in", desc: "A slow push towards the centre.", video: true },
  { id: "zoomout", group: "Movement", name: "Slow zoom out", desc: "A slow pull back.", video: true },
  { id: "panleft", group: "Movement", name: "Pan left", desc: "The camera glides to the left.", video: true },
  { id: "panright", group: "Movement", name: "Pan right", desc: "The camera glides to the right.", video: true },
  { id: "drift", group: "Movement", name: "Drift", desc: "A slow glide across a corner.", video: true },
  { id: "tilt", group: "Movement", name: "Tilt", desc: "A slight rotation while it zooms.", video: true },
  { id: "parallax", group: "Movement", name: "Parallax slide", desc: "The photo slides while it zooms, so it feels like depth." },
  { id: "ramp", group: "Beat and energy", name: "Speed ramp", desc: "A fast punch-in that eases slow.", video: true },
  { id: "pulse", group: "Beat and energy", name: "Pulse", desc: "A zoom beat, like a heartbeat.", video: true },
  { id: "zshake", group: "Beat and energy", name: "Zoom shake", desc: "A punchy zoom with a quick shake.", video: true },
  { id: "handheld", group: "Beat and energy", name: "Handheld", desc: "A camera-shake feel, like filming by hand.", video: true },
  { id: "pendulum", group: "Beat and energy", name: "Pendulum", desc: "Swings gently left and right.", video: false },
  { id: "bounce", group: "Beat and energy", name: "Bounce", desc: "Drops in and settles with a small bounce." },
  { id: "pop", group: "Beat and energy", name: "Pop in", desc: "Starts big and snaps into place." },
  { id: "auto", group: "Auto", name: "Auto mix", desc: "A different movement on each photo." }
];
const AUTO_ORDER = ["zoomin", "panleft", "ramp", "panright", "drift", "pop", "zoomout", "parallax", "pulse", "tilt"];
const MOTION_ALIAS = { panup: "panleft", pandown: "panright" };

// ---- Extra effects (look and light). One can be added on top of any movement ----
const EFFECTS = [
  { id: "none", group: "Look and light", name: "None", desc: "No extra effect.", video: true },
  { id: "rgbsplit", group: "Look and light", name: "RGB split", desc: "The red and blue colours drift apart at the edges.", video: true },
  { id: "glitch", group: "Look and light", name: "Glitch", desc: "Quick colour-split flickers and noise bursts.", video: true },
  { id: "flash", group: "Look and light", name: "Flash", desc: "A short white flash at the start.", video: true },
  { id: "flicker", group: "Look and light", name: "Film flicker", desc: "Old-film brightness flicker with grain.", video: true },
  { id: "leak", group: "Look and light", name: "Light leak", desc: "A warm flare sweeps across the picture.", video: true },
  { id: "glow", group: "Look and light", name: "Glow", desc: "A soft bloom around the bright parts.", video: true },
  { id: "vignette", group: "Look and light", name: "Vignette focus", desc: "Dark edges that draw the eye in.", video: true },
  { id: "bars", group: "Look and light", name: "Cinema bars", desc: "Black bars top and bottom, like a movie.", video: true },
  { id: "blurreveal", group: "Look and light", name: "Blur reveal", desc: "Starts blurry, then sharpens.", video: true }
];
// Old drafts used these as a "motion"
const MOTION_TO_EFFECT = { flash: "flash", glitch: "glitch", flicker: "flicker", vignette: "vignette", bars: "bars", blurreveal: "blurreveal" };

// ---- Opening and ending of the whole clip ----
const OPENINGS = [
  { id: "fadeblack", name: "Fade from black", desc: "Starts from black." },
  { id: "flash", name: "Flash in", desc: "Starts with a bright white flash." },
  { id: "blurin", name: "Blur in", desc: "Starts blurry, then sharpens." },
  { id: "glitchin", name: "Glitch in", desc: "Starts with a colour glitch." },
  { id: "none", name: "None", desc: "Starts straight on the first photo." }
];
const ENDINGS = [
  { id: "fadeblack", name: "Fade to black", desc: "Ends by fading to black." },
  { id: "dipwhite", name: "Dip to white", desc: "Ends by fading to white." },
  { id: "blurout", name: "Blur out", desc: "Ends by blurring away." },
  { id: "glitchout", name: "Glitch out", desc: "Ends with a colour glitch." },
  { id: "none", name: "Hard stop", desc: "Stops straight on the last photo." }
];

// ---- Video clips only: what happens to a moment ----
const VIDEO_FX = [
  { id: "none", name: "None", desc: "The moment plays normally." },
  { id: "freeze", name: "Freeze moment", desc: "The picture freezes for about 1.5 seconds in the middle of the clip while the sound keeps going." },
  { id: "reverse", name: "Reverse", desc: "Near the end, the last 2 seconds play again backwards. Needs a clip of at least 5 seconds." },
  { id: "slowmo", name: "Slow motion", desc: "The middle of the clip drops to half speed for about 3 seconds. Needs a clip of at least 5 seconds." },
  { id: "timelapse", name: "Timelapse", desc: "The middle of the clip speeds up to double speed. Needs a clip of at least 5 seconds." }
];

// ---- Text ----
const CAPTION_STYLES = [
  { id: "bold", name: "Bold", desc: "Big white text with a dark outline. Easy to read on any photo.", font: "DejaVu Sans", bold: 1, italic: 0, size: 1, outline: 4, box: false, upper: false },
  { id: "clean", name: "Clean", desc: "Smaller, light text with a soft shadow. Quiet and modern.", font: "Liberation Sans", bold: 0, italic: 0, size: 0.85, outline: 2, box: false, upper: false },
  { id: "boxed", name: "Boxed", desc: "White text on a dark box. Reads well on busy photos.", font: "DejaVu Sans", bold: 1, italic: 0, size: 0.9, outline: 0, box: true, upper: false },
  { id: "elegant", name: "Elegant", desc: "A classic italic serif. Good for weddings and fashion.", font: "Liberation Serif", bold: 0, italic: 1, size: 1.05, outline: 3, box: false, upper: false },
  { id: "loud", name: "Loud", desc: "Tall capital letters. Good for sales and announcements.", font: "Liberation Sans Narrow", bold: 1, italic: 0, size: 1.2, outline: 4, box: false, upper: true }
];
const CAPTION_POS = { top: 8, middle: 5, bottom: 2 };
const CAPTION_ANIMS = [
  { id: "fade", name: "Fade", desc: "The text fades in and out." },
  { id: "pop", name: "Pop", desc: "The text pops in with a bounce." },
  { id: "type", name: "Type on", desc: "The text types itself out, letter by letter." },
  { id: "slide", name: "Slide up", desc: "The text slides up into place." }
];

// ---- Extras on each photo ----
const FRAMES = [
  { id: "none", name: "No frame", desc: "The photo fills the screen." },
  { id: "white", name: "White border", desc: "A clean white border around each photo." },
  { id: "polaroid", name: "Polaroid", desc: "A white instant-photo frame with a wider bottom." },
  { id: "film", name: "Film strip", desc: "Black film edges with holes on both sides." }
];
const COUNTERS = [
  { id: "none", name: "None", desc: "No counter." },
  { id: "number", name: "Numbers", desc: "A small 1/5 counter in the corner." },
  { id: "bar", name: "Progress bar", desc: "A thin bar along the top that fills up." }
];
const TAG_POS = { tl: 7, tr: 9, bl: 1, br: 3 };
const COLLAGES = [
  { id: "none", name: "One at a time", desc: "One photo on screen at a time." },
  { id: "two", name: "Two at a time", desc: "Two photos together on screen, split in half." },
  { id: "three", name: "Three at a time", desc: "Three photos together on screen." },
  { id: "ba", name: "Before and after", desc: "Photos in pairs, labelled BEFORE and AFTER." }
];
const SPEEDS = [
  { id: "story", name: "Slow story", desc: "About 5 seconds a photo.", seconds: 5 },
  { id: "normal", name: "Normal", desc: "About 3 seconds a photo.", seconds: 3 },
  { id: "fast", name: "Fast", desc: "About 1.5 seconds a photo.", seconds: 1.5 },
  { id: "bpm90", name: "Beat montage, 90 BPM", desc: "One photo on every beat at a relaxed pace.", seconds: 0.67 },
  { id: "bpm120", name: "Beat montage, 120 BPM", desc: "One photo on every beat at a pop-song pace.", seconds: 0.5 },
  { id: "bpm140", name: "Beat montage, 140 BPM", desc: "A very fast cut on every beat.", seconds: 0.5 }
];

const SIZES = { vertical: [720, 1280], square: [720, 720], wide: [1280, 720] };

const byId = list => Object.fromEntries(list.map(x => [x.id, x]));
const LOOK_BY = byId(LOOKS), TRANS_BY = byId(TRANSITIONS), MOTION_BY = byId(MOTIONS), EFFECT_BY = byId(EFFECTS), CAP_BY = byId(CAPTION_STYLES);
const OPEN_BY = byId(OPENINGS), END_BY = byId(ENDINGS), VFX_BY = byId(VIDEO_FX), ANIM_BY = byId(CAPTION_ANIMS), FRAME_BY = byId(FRAMES), COUNTER_BY = byId(COUNTERS), COLLAGE_BY = byId(COLLAGES);

// Anything that is not on a menu (or that this server's ffmpeg cannot do) quietly becomes the safe default
const broken = new Set();
const ok = (kind, id) => !broken.has(kind + ":" + id);
function pick(map, kind, id, fallback) { return map[id] && ok(kind, id) ? id : fallback; }
const canonLook = id => (LOOK_BY[LOOK_ALIAS[id] || id] ? (LOOK_ALIAS[id] || id) : "");
const canonTrans = id => (TRANS_BY[TRANS_ALIAS[id] || id] ? (TRANS_ALIAS[id] || id) : "");
function canonMotion(id) { id = MOTION_ALIAS[id] || id; return MOTION_BY[id] ? id : ""; }
// Works out the movement and the extra effect from the two values the app sends
function motionPair(motion, effect) {
  let m = String(motion || ""), e = String(effect || "");
  if (MOTION_TO_EFFECT[m]) { if (!EFFECT_BY[e] || e === "none") e = MOTION_TO_EFFECT[m]; m = "zoomin"; }
  m = canonMotion(m) || "zoomin";
  if (!ok("motion", m) && m !== "auto") m = "zoomin";
  if (!EFFECT_BY[e] || !ok("effect", e)) e = "none";
  return { motion: m, effect: e };
}

// Wraps a colour chain so its strength can be Light, Normal or Strong
function lookGraph(id, strength, inL, outL, tag) {
  id = canonLook(id);
  const look = LOOK_BY[id];
  if (!look || !ok("look", id)) return "[" + inL + "]null[" + outL + "]";
  const chain = look.g.replace(/@(\d)/g, (m, n) => tag + "_" + n);
  if (strength === "strong") return "[" + inL + "]" + chain + ",eq=contrast=1.08:saturation=1.14[" + outL + "]";
  const k = STRENGTH[strength] || 1;
  if (k >= 1) return "[" + inL + "]" + chain + "[" + outL + "]";
  return "[" + inL + "]split=2[" + tag + "_o][" + tag + "_s];[" + tag + "_s]" + chain + "[" + tag + "_c];[" + tag + "_o][" + tag + "_c]blend=all_mode=normal:all_opacity=" + k + "[" + outL + "]";
}

// ---- Movement for one still photo ----
// The input is the photo scaled to cover 2x the output size (so zooms stay sharp); the output is W x H at `fps`.
function stillMotion(id, i, S, W, H, fps, inL, outL, tag, strength) {
  if (id === "auto") id = AUTO_ORDER[i % AUTO_ORDER.length];
  id = canonMotion(id);
  if (!id || !ok("motion", id)) id = "zoomin";
  const k = kOf(strength), N = Math.max(2, Math.round(S * fps)), s = W + "x" + H;
  const zp = (z, x, y) => "zoompan=z='" + z + "':x='" + x + "':y='" + y + "':d=1:s=" + s + ":fps=" + fps;
  const cx = "iw/2-(iw/zoom/2)", cy = "ih/2-(ih/zoom/2)";
  const A = f2(0.22 * k), P = f2(1 + 0.2 * k);
  let g;
  switch (id) {
    case "none": g = zp("1", cx, cy); break;
    case "zoomin": g = zp("1+" + A + "*on/" + N, cx, cy); break;
    case "zoomout": g = zp("1+" + A + "-" + A + "*on/" + N, cx, cy); break;
    case "panleft": g = zp(P, "(iw-iw/zoom)*(1-on/" + N + ")", cy); break;
    case "panright": g = zp(P, "(iw-iw/zoom)*on/" + N, cy); break;
    case "drift": g = zp(f2(1 + 0.24 * k), "(iw-iw/zoom)*on/" + N, "(ih-ih/zoom)*on/" + N); break;
    case "parallax": g = zp("1+" + f2(0.1 * k) + "+" + f2(0.12 * k) + "*on/" + N, "(iw-iw/zoom)*on/" + N, cy); break;
    case "ramp": g = zp("1+" + f2(0.4 * k) + "*(1-pow(1-min(1,on/" + N + "),3))", cx, cy); break;
    case "pulse": g = zp("1+" + f2(0.07 * k) + "+" + f2(0.08 * k) + "*pow(sin(on*PI/" + f2(fps * 0.6) + "),2)", cx, cy); break;
    case "zshake": {
      const e = "pow(max(0,sin(on*PI/" + f2(fps * 0.6) + ")),2)";
      g = zp("1.12+" + f2(0.08 * k) + "*" + e, cx + "+" + e + "*sin(on*3.1)*iw*" + f2(0.03 * k), cy + "+" + e + "*cos(on*2.7)*ih*" + f2(0.03 * k)); break;
    }
    case "handheld": g = zp(f2(1.12 + 0.03 * k), cx + "+sin(on*0.45)*iw*" + f2(0.02 * k) + "+sin(on*1.3)*iw*" + f2(0.006 * k), cy + "+cos(on*0.37)*ih*" + f2(0.02 * k) + "+cos(on*1.1)*ih*" + f2(0.006 * k)); break;
    case "tilt": g = "rotate=a='" + f2(-0.05 * k) + "+" + f2(0.1 * k) + "*t/" + f2(S) + "':ow=iw:oh=ih:c=black@0," + zp(f2(1.2 + 0.1 * k) + "-" + f2(0.08 * k) + "*on/" + N, cx, cy); break;
    case "pendulum": g = "rotate=a='" + f2(0.06 * k) + "*sin(2*PI*t/2.6)':ow=iw:oh=ih:c=black@0," + zp(f2(1.18 + 0.06 * k) + "+" + f2(0.05 * k) + "*on/" + N, cx, cy); break;
    case "bounce": g = zp("1.1+" + f2(0.1 * k) + "*exp(-on/10)*cos(on*0.5)+" + f2(0.08 * k) + "*on/" + N, cx, cy + "+ih*" + f2(0.03 * k) + "*exp(-on/9)*cos(on*0.5)"); break;
    case "pop": g = zp("1+" + f2(0.12 * k) + "*on/" + N + "+" + f2(0.4 * k) + "*max(0,1-on/" + f2(fps * 0.4) + ")", cx, cy); break;
    default: g = zp("1+" + A + "*on/" + N, cx, cy);
  }
  return "[" + inL + "]" + g + "[" + outL + "]";
}

// ---- Extra effect on top (works on stills and on video) ----
function lightFx(id, dur, W, H, inL, outL, tag, strength) {
  if (!EFFECT_BY[id] || id === "none" || !ok("effect", id)) return "[" + inL + "]null[" + outL + "]";
  const k = kOf(strength), i = "[" + inL + "]", o = "[" + outL + "]";
  switch (id) {
    case "rgbsplit": { const r = Math.max(2, Math.round(9 * k * W / 720)); return i + "rgbashift=rh=" + r + ":bh=-" + r + ":gv=" + Math.round(r / 3) + o; }
    case "glitch": {
      const r = Math.round(22 * k * W / 720), win = "enable='lt(mod(t,1.1),0.13)'";
      return i + "rgbashift=rh=" + r + ":bh=-" + r + ":gv=" + Math.round(r / 2) + ":" + win + ",noise=alls=45:allf=t:" + win + o;
    }
    case "flash": return i + "eq=brightness='max(0,0.9*(1-t/0.3))':eval=frame" + o;
    case "flicker": return i + "eq=brightness='" + f2(0.09 * k) + "*sin(t*43)+" + f2(0.05 * k) + "*sin(t*17)':eval=frame,noise=alls=8:allf=t" + o;
    case "leak": {
      // A soft orange band that sweeps across, added with "screen" so it only brightens
      const per = Math.max(2, Math.min(4, dur));
      const m = "exp(-pow((X/W-(-0.25+1.5*mod(T/" + f2(per) + ",1)))*2.4,2))*(0.55+0.45*(1-Y/H))";
      return i + "split=2[" + tag + "a][" + tag + "b];[" + tag + "b]format=gbrp,geq=r='255*" + m + "':g='125*" + m + "':b='35*" + m + "'[" + tag + "c];[" + tag + "a]format=gbrp[" + tag + "d];[" + tag + "d][" + tag + "c]blend=all_mode=screen:all_opacity=" + f2(Math.min(1, 0.85 * k)) + ",format=yuv420p" + o;
    }
    case "glow": return i + "format=gbrp,split=2[" + tag + "a][" + tag + "b];[" + tag + "b]gblur=sigma=" + Math.round(20 * W / 720) + ",eq=brightness=0.06[" + tag + "c];[" + tag + "a][" + tag + "c]blend=all_mode=screen:all_opacity=" + f2(Math.min(0.9, 0.5 * k)) + ",format=yuv420p" + o;
    case "vignette": return i + "vignette=angle=PI/" + f2(3.6 + 1.2 * k) + o;
    case "bars": return i + "drawbox=x=0:y=0:w=iw:h=ih*0.13:color=black:t=fill,drawbox=x=0:y=ih*0.87:w=iw:h=ih*0.13:color=black:t=fill" + o;
    case "blurreveal": return i + "split=2[" + tag + "a][" + tag + "b];[" + tag + "b]gblur=sigma=" + Math.round(24 * W / 720) + "[" + tag + "c];[" + tag + "a][" + tag + "c]blend=all_expr='A*min(1,T/1.1)+B*(1-min(1,T/1.1))'" + o;
    default: return i + "null" + o;
  }
}

// ---- Movement for a piece of real video (only the ones marked video: true) ----
// The input is already W x H.
function videoMotion(id, dur, W, H, inL, outL, tag, strength) {
  id = canonMotion(id);
  if (!id || !MOTION_BY[id] || !MOTION_BY[id].video || !ok("motion", id) || id === "none") return "[" + inL + "]null[" + outL + "]";
  const k = kOf(strength), s = W + "x" + H, N = Math.max(2, Math.round(dur * 25));
  const big = "[" + inL + "]scale=" + W * 2 + ":" + H * 2 + ":flags=bilinear,";
  const zp = (z, x, y) => "zoompan=z='" + z + "':x='" + x + "':y='" + y + "':d=1:s=" + s + ":fps=25";
  const cx = "iw/2-(iw/zoom/2)", cy = "ih/2-(ih/zoom/2)", o = "[" + outL + "]";
  switch (id) {
    case "zoomin": return big + zp("1+" + f2(0.14 * k) + "*on/" + N, cx, cy) + o;
    case "zoomout": return big + zp("1+" + f2(0.14 * k) + "-" + f2(0.14 * k) + "*on/" + N, cx, cy) + o;
    case "ramp": return big + zp("1+" + f2(0.3 * k) + "*(1-pow(1-min(1,on/" + N + "),3))", cx, cy) + o;
    case "pulse": return big + zp("1+" + f2(0.05 * k) + "+" + f2(0.06 * k) + "*pow(sin(on*PI/15),2)", cx, cy) + o;
    case "zshake": { const e = "pow(max(0,sin(on*PI/15)),2)"; return big + zp("1.08+" + f2(0.06 * k) + "*" + e, cx + "+" + e + "*sin(on*3.1)*iw*" + f2(0.02 * k), cy + "+" + e + "*cos(on*2.7)*ih*" + f2(0.02 * k)) + o; }
    case "panleft": return big + zp(f2(1.16 + 0.04 * k), "(iw-iw/zoom)*(1-on/" + N + ")", cy) + o;
    case "panright": return big + zp(f2(1.16 + 0.04 * k), "(iw-iw/zoom)*on/" + N, cy) + o;
    case "drift": return big + zp(f2(1.14 + 0.04 * k), "(iw-iw/zoom)*on/" + N, "(ih-ih/zoom)*on/" + N) + o;
    case "tilt": return big + zp(f2(1.16 + 0.04 * k), cx, "(ih-ih/zoom)*(1-on/" + N + ")") + o;
    case "handheld": return big + zp(f2(1.08 + 0.02 * k), cx + "+sin(on*0.45)*iw*" + f2(0.014 * k), cy + "+cos(on*0.37)*ih*" + f2(0.014 * k)) + o;
    default: return "[" + inL + "]null" + o;
  }
}

// ---- Joining pieces ----
// plan[k] describes the joint between piece k and piece k+1.
function resolveTrans(id, k) {
  id = canonTrans(id) || "fade";
  if (id === "mix") id = MIX_ORDER[k % MIX_ORDER.length];
  if (!ok("transition", id)) id = "fade";
  return id;
}
function joinPlan(ids, lens, scale) {
  const sc = scale > 0 ? scale : 1;
  const plan = [];
  for (let k = 0; k < lens.length - 1; k++) {
    const id = resolveTrans(Array.isArray(ids) ? ids[k] : ids, k), t = TRANS_BY[id];
    const room = 0.4 * Math.min(lens[k], lens[k + 1]);
    const cut = t.x === null;
    plan.push({ id, x: cut ? "fade" : t.x, d: cut ? 0.04 : Math.max(0.06, Math.min(t.d * sc, room)), win: cut ? null : t.win || null, cut });
  }
  return plan;
}
// The extra effect laid over a joint: from t0 to t1 on the finished picture
function windowGraph(win, t0, t1, W, H, inL, outL, tag) {
  const A = t0.toFixed(3), B = t1.toFixed(3), en = "enable='between(t," + A + "," + B + ")'", dur = Math.max(0.05, t1 - t0).toFixed(3);
  const s = W / 720, sig = n => Math.round(n * s);
  const f = chain => "[" + inL + "]" + chain + "[" + outL + "]";
  // A tinted copy of the joint that fades in and out over the picture, so the colour rises and falls smoothly
  const tint = (chain, frac) => {
    const fd = (Math.max(0.05, t1 - t0) * frac).toFixed(3), tl = Math.max(0.05, t1 - t0).toFixed(3);
    return "[" + inL + "]split=2[" + tag + "a][" + tag + "b];[" + tag + "b]trim=start=" + A + ":end=" + B + ",setpts=PTS-STARTPTS," + chain + ",format=yuva420p,fade=t=in:st=0:d=" + fd + ":alpha=1,fade=t=out:st=" + (tl - fd).toFixed(3) + ":d=" + fd + ":alpha=1,setpts=PTS+" + A + "/TB[" + tag + "c];[" + tag + "a][" + tag + "c]overlay=eof_action=pass[" + outL + "]";
  };
  switch (win) {
    case "hblur": return f("gblur=sigma=" + sig(46) + ":sigmaV=0:steps=2:" + en);
    case "blur": return f("gblur=sigma=" + sig(16) + ":steps=2:" + en);
    case "burn": return tint("colorbalance=rs=.9:gs=-.1:bs=-.9:rm=.8:gm=-.1:bm=-.8:rh=.95:gh=-.05:bh=-.95,colorchannelmixer=rr=1:gg=0.62:bb=0.28,eq=brightness=0.05:saturation=1.3", 0.35);
    case "rgb": return f("rgbashift=rh=" + sig(30) + ":bh=-" + sig(30) + ":gv=" + sig(12) + ":gh=-" + sig(8) + ":" + en);
    case "strobe": return f("eq=brightness='0.5*gt(sin((t-" + A + ")*75),0.1)':eval=frame:" + en);
    case "tear": return f("rgbashift=rh=" + sig(14) + ":bh=-" + sig(14) + ":" + en + ",noise=alls=14:allf=t:" + en);
    case "leak": return tint("colorbalance=rs=.6:gs=.12:bs=-.5:rm=.35:gm=.05:bm=-.3,eq=brightness=0.2:saturation=1.2", 0.45);
    case "glow": return f("gblur=sigma=" + sig(6) + ":" + en + ",eq=brightness='0.14*sin(PI*(t-" + A + ")/" + dur + ")':eval=frame:" + en);
    case "spin": {
      // A copy of the picture that zooms and twirls through the joint, laid over the top
      const u = "pow(max(0,sin(PI*(t-" + A + ")/" + dur + ")),0.7)";
      return "[" + inL + "]split=2[" + tag + "a][" + tag + "b];[" + tag + "b]trim=start=" + A + ":end=" + B + ",setpts=PTS-STARTPTS+" + A + "/TB,scale=w='" + W + "*(1+2.2*" + u + ")':h='" + H + "*(1+2.2*" + u + ")':eval=frame,rotate=a='2*PI*(t-" + A + ")/" + dur + "':ow=" + W + ":oh=" + H + ":fillcolor=black[" + tag + "c];[" + tag + "a][" + tag + "c]overlay=eof_action=pass:" + en + "[" + outL + "]";
    }
    case "shake": {
      const amp = Math.round(0.05 * W);
      return "[" + inL + "]split=2[" + tag + "a][" + tag + "b];[" + tag + "b]trim=start=" + A + ":end=" + B + ",setpts=PTS-STARTPTS+" + A + "/TB,scale=" + Math.round(W * 1.14) + ":" + Math.round(H * 1.14) + ",crop=" + W + ":" + H + ":x='(in_w-out_w)/2+(random(1)-0.5)*" + amp + "':y='(in_h-out_h)/2+(random(2)-0.5)*" + amp + "'[" + tag + "c];[" + tag + "a][" + tag + "c]overlay=eof_action=pass:" + en + "[" + outL + "]";
    }
    default: return f("null");
  }
}
// Joins labelled pieces with their joints. lens[i] is the real length of piece i.
function joinGraph(labels, lens, plan, outL, W, H, tag) {
  const g = [], wins = [];
  let prev = labels[0], acc = lens[0];
  for (let k = 0; k < plan.length; k++) {
    const p = plan[k], off = Math.max(0, acc - p.d), out = k === plan.length - 1 ? tag + "_jx" : tag + "_j" + k;
    g.push("[" + prev + "][" + labels[k + 1] + "]xfade=transition=" + p.x + ":duration=" + p.d.toFixed(3) + ":offset=" + off.toFixed(3) + "[" + out + "]");
    p.t0 = off; p.t1 = off + p.d;
    prev = out; acc += lens[k + 1] - p.d;
    if (p.win && p.d >= 0.1) wins.push(p);
  }
  wins.forEach((p, n) => {
    const out = n === wins.length - 1 ? outL : tag + "_w" + n;
    g.push(windowGraph(p.win, p.t0, p.t1, W, H, prev, out, tag + "_x" + n));
    prev = out;
  });
  if (!wins.length) g.push("[" + prev + "]null[" + outL + "]");
  return { g, total: acc };
}

// ---- Opening and ending of the whole clip ----
function openingGraph(id, inL, outL, W) {
  const i = "[" + inL + "]", o = "[" + outL + "]", s = W / 720;
  switch (id) {
    case "none": return i + "null" + o;
    case "flash": return i + "eq=brightness='max(0,1-t/0.4)':eval=frame:enable='lt(t,0.4)'" + o;
    case "blurin": return i + [[0, 0.25, 26], [0.25, 0.5, 14], [0.5, 0.75, 6]].map(([a, b, sg]) => "gblur=sigma=" + Math.round(sg * s) + ":steps=2:enable='between(t," + a + "," + b + ")'").join(",") + o;
    case "glitchin": return i + "rgbashift=rh=" + Math.round(28 * s) + ":bh=-" + Math.round(28 * s) + ":gv=" + Math.round(10 * s) + ":enable='between(t,0.05,0.12)+between(t,0.2,0.26)',noise=alls=50:allf=t:enable='lt(t,0.3)'" + o;
    default: return i + "fade=t=in:st=0:d=0.45" + o;
  }
}
function endingGraph(id, total, inL, outL, W) {
  const i = "[" + inL + "]", o = "[" + outL + "]", s = W / 720, T = Math.max(1, total);
  switch (id) {
    case "none": return i + "null" + o;
    case "dipwhite": return i + "fade=t=out:st=" + Math.max(0, T - 0.6).toFixed(2) + ":d=0.6:color=white" + o;
    case "blurout": return i + [[0.75, 0.5, 6], [0.5, 0.25, 14], [0.25, 0, 26]].map(([a, b, sg]) => "gblur=sigma=" + Math.round(sg * s) + ":steps=2:enable='between(t," + (T - a).toFixed(2) + "," + (T - b).toFixed(2) + ")'").join(",") + "," + "fade=t=out:st=" + Math.max(0, T - 0.3).toFixed(2) + ":d=0.3" + o;
    case "glitchout": return i + "rgbashift=rh=" + Math.round(28 * s) + ":bh=-" + Math.round(28 * s) + ":gv=" + Math.round(10 * s) + ":enable='between(t," + (T - 0.35).toFixed(2) + "," + (T - 0.28).toFixed(2) + ")+between(t," + (T - 0.2).toFixed(2) + "," + (T - 0.12).toFixed(2) + ")',noise=alls=50:allf=t:enable='gt(t," + (T - 0.4).toFixed(2) + ")',fade=t=out:st=" + Math.max(0, T - 0.2).toFixed(2) + ":d=0.2" + o;
    default: return i + "fade=t=out:st=" + Math.max(0, T - 0.5).toFixed(2) + ":d=0.5" + o;
  }
}

// A longer opening or ending for video clips. It plays on a held first or last frame (length L seconds), so it never covers the video itself.
function introGraph(id, inL, outL, W, L) {
  const i = "[" + inL + "]", o = "[" + outL + "]", s = W / 720, l = L.toFixed(2);
  switch (id) {
    case "flash": return i + "eq=brightness='max(0,1-t/" + (L * 0.8).toFixed(2) + ")':eval=frame,fade=t=in:st=0:d=0.1:color=white" + o;
    case "blurin": return i + [0, 1, 2, 3, 4].map(n => "gblur=sigma=" + Math.round([34, 22, 13, 6, 2][n] * s) + ":steps=2:enable='between(t," + (L * n / 5).toFixed(2) + "," + (L * (n + 1) / 5).toFixed(2) + ")'").join(",") + o;
    case "glitchin": return i + "rgbashift=rh=" + Math.round(34 * s) + ":bh=-" + Math.round(34 * s) + ":gv=" + Math.round(12 * s) + ":enable='between(t,0.05,0.2)+between(t,0.35,0.45)+between(t,0.6,0.68)',noise=alls=55:allf=t:enable='lt(t," + (L * 0.7).toFixed(2) + ")'" + o;
    default: return i + "fade=t=in:st=0:d=" + l + o;
  }
}
function outroGraph(id, inL, outL, W, L) {
  const i = "[" + inL + "]", o = "[" + outL + "]", s = W / 720, l = L.toFixed(2);
  switch (id) {
    case "dipwhite": return i + "fade=t=out:st=0.15:d=" + (L - 0.15).toFixed(2) + ":color=white" + o;
    case "blurout": return i + [0, 1, 2, 3, 4].map(n => "gblur=sigma=" + Math.round([2, 6, 13, 22, 34][n] * s) + ":steps=2:enable='between(t," + (L * n / 5).toFixed(2) + "," + (L * (n + 1) / 5).toFixed(2) + ")'").join(",") + ",fade=t=out:st=" + (L * 0.6).toFixed(2) + ":d=" + (L * 0.4).toFixed(2) + o;
    case "glitchout": return i + "rgbashift=rh=" + Math.round(34 * s) + ":bh=-" + Math.round(34 * s) + ":gv=" + Math.round(12 * s) + ":enable='between(t,0.1,0.18)+between(t,0.35,0.45)+between(t,0.6,0.7)',noise=alls=55:allf=t:enable='gt(t,0.1)',fade=t=out:st=" + (L * 0.7).toFixed(2) + ":d=" + (L * 0.3).toFixed(2) + o;
    default: return i + "fade=t=out:st=0.15:d=" + (L - 0.15).toFixed(2) + o;
  }
}

// ---- Transition sounds: a whoosh or a hit at each joint, made from noise and a low tone ----
const HIT_TRANS = new Set(["flash", "burn", "rgb", "strobe", "tear", "shake", "punch", "dipwhite", "cut"]);
function soundGraph(plan, outL) {
  const joints = plan.filter(p => p.d >= 0.1 || p.cut);
  if (!joints.length) return null;
  const hits = joints.filter(p => HIT_TRANS.has(p.id)), whooshes = joints.filter(p => !HIT_TRANS.has(p.id));
  const g = [], tails = [];
  const make = (list, name, src) => {
    if (!list.length) return;
    g.push(src + (list.length > 1 ? ",asplit=" + list.length + list.map((_, n) => "[" + name + n + "]").join("") : "[" + name + "0]"));
    list.forEach((p, n) => {
      const ms = Math.max(0, Math.round((p.t0 - (name === "sw" ? 0.12 : 0.02)) * 1000));
      g.push("[" + name + n + "]adelay=" + ms + "|" + ms + ",aformat=sample_fmts=fltp:channel_layouts=stereo[" + name + "d" + n + "]");
      tails.push("[" + name + "d" + n + "]");
    });
  };
  make(whooshes, "sw", "anoisesrc=d=0.5:c=pink:r=44100:a=0.9,highpass=f=500,lowpass=f=6500,afade=t=in:d=0.22,afade=t=out:st=0.26:d=0.24,volume=0.55,aformat=sample_fmts=fltp:channel_layouts=mono");
  make(hits, "sh", "sine=f=62:d=0.32:r=44100,afade=t=out:st=0.02:d=0.3,volume=1.1,aformat=sample_fmts=fltp:channel_layouts=mono");
  g.push(tails.join("") + "amix=inputs=" + tails.length + ":duration=longest:normalize=0,volume=0.5[" + outL + "]");
  return g;
}

// ---- Self-test at start-up: this server's ffmpeg may be older than the one the recipes were written on ----
// Each item is tried on a tiny picture. Anything that fails is switched off and falls back to a safe default.
async function selfTest(runFfmpeg) {
  const tiny = (graph, n = 6) => runFfmpeg(["-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=s=160x90:r=25:d=2", "-filter_complex", graph, "-map", "[o]", "-frames:v", String(n), "-f", "null", "-"]);
  for (const l of LOOKS) { try { await tiny(lookGraph(l.id, "light", "0:v", "o", "t")); await tiny(lookGraph(l.id, "strong", "0:v", "o", "t")); } catch { broken.add("look:" + l.id); } }
  for (const m of MOTIONS) {
    if (m.id === "auto") continue;
    try { await tiny("[0:v]scale=320:180[b];" + stillMotion(m.id, 0, 1, 160, 90, 25, "b", "o", "t", "strong")); } catch { broken.add("motion:" + m.id); }
  }
  for (const e of EFFECTS) {
    if (e.id === "none") continue;
    try { await tiny(lightFx(e.id, 2, 160, 90, "0:v", "o", "t", "strong")); } catch { broken.add("effect:" + e.id); }
  }
  for (const t of TRANSITIONS) {
    if (t.id === "mix" || t.x === null) continue;
    try {
      const plan = joinPlan(t.id, [1.5, 1.5]);
      const j = joinGraph(["a", "b"], [1.5, 1.5], plan, "o", 160, 90, "q");
      await runFfmpeg(["-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=s=160x90:r=25:d=2", "-f", "lavfi", "-i", "testsrc2=s=160x90:r=25:d=2", "-filter_complex", "[0:v]settb=AVTB,fps=25[a];[1:v]settb=AVTB,fps=25[b];" + j.g.join(";"), "-map", "[o]", "-frames:v", "50", "-f", "null", "-"]);
    } catch { broken.add("transition:" + t.id); }
  }
  for (const o of OPENINGS) { try { await tiny(openingGraph(o.id, "0:v", "o", 160)); } catch { broken.add("opening:" + o.id); } }
  for (const e of ENDINGS) { try { await tiny(endingGraph(e.id, 2, "0:v", "o", 160)); } catch { broken.add("ending:" + e.id); } }
  try {
    const sg = soundGraph([{ id: "whip", d: 0.3, t0: 0.5 }, { id: "flash", d: 0.2, t0: 1 }], "o");
    await runFfmpeg(["-y", "-hide_banner", "-loglevel", "error", "-filter_complex", sg.join(";"), "-map", "[o]", "-t", "2", "-f", "null", "-"]);
  } catch { broken.add("sounds:all"); }
  return [...broken];
}

module.exports = {
  STRENGTH, LOOKS, TRANSITIONS, MOTIONS, EFFECTS, OPENINGS, ENDINGS, VIDEO_FX, CAPTION_STYLES, CAPTION_POS, CAPTION_ANIMS, FRAMES, COUNTERS, TAG_POS, COLLAGES, SPEEDS, SIZES,
  LOOK_BY, TRANS_BY, MOTION_BY, EFFECT_BY, CAP_BY, OPEN_BY, END_BY, VFX_BY, ANIM_BY, FRAME_BY, COUNTER_BY, COLLAGE_BY, MIX_ORDER, LOOK_ALIAS, TRANS_ALIAS,
  canonLook, canonTrans, canonMotion, motionPair, lookGraph, stillMotion, lightFx, videoMotion, joinPlan, joinGraph, windowGraph, openingGraph, endingGraph, introGraph, outroGraph, soundGraph, resolveTrans,
  selfTest, pick, ok, broken, MOTION_TO_EFFECT
};
