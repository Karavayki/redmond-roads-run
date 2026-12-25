# Downloads the CC0 sound takes listed in PICK from Freesound, checks each page says CC0, trims and
# normalises them with ffmpeg into web/sfx/ and writes web/sfx/manifest.json. Usage: python3 -I tools/sounds.py web/sfx
import re, sys, json, urllib.request, html, os, subprocess
def get(u, binary=False):
    req = urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0 (game-audio-research)"})
    d = urllib.request.urlopen(req, timeout=60).read()
    return d if binary else d.decode("utf-8", "ignore")
PICK = {  # kind: [(path, start, dur)]
 "crash": [("/people/Logicogonist/sounds/807437/", 0, 1.0), ("/people/magnuswaker/sounds/592388/", 0, 2.4), ("/people/CogFireStudios/sounds/420356/", 0, 2.0), ("/people/qubodup/sounds/151624/", 0, 0.6), ("/people/Feed_/sounds/545692/", 0, 0.6)],
 "smash": [("/people/ajanhallinta/sounds/650701/", 0, 0.5), ("/people/falcospizaetus/sounds/489924/", 0, 0.7), ("/people/kyles/sounds/453764/", 0, 1.4), ("/people/SoundDesignForYou/sounds/697758/", 0, 1.4)],
 "glass": [("/people/unfa/sounds/221528/", 0, 1.9), ("/people/AlterKartoffelsack/sounds/465946/", 0, 2.0)],
 "horn": [("/people/DuranBurrus/sounds/547667/", 0, 1.2), ("/people/99021905683/sounds/571348/", 0, 0.95), ("/people/innov8_Music/sounds/871628/", 0, 1.0)],
 "splash": [("/people/qubodup/sounds/867457/", 0, 1.1), ("/people/Bricklover/sounds/532888/", 0, 2.6)],
 "hydrant": [("/people/jdr3productions/sounds/637125/", 8, 3.5)],
 "screech": [("/people/audible-edge/sounds/71736/", None, 2.4)],
}
out = sys.argv[1]; os.makedirs(out, exist_ok=True); os.makedirs("/tmp/sfx", exist_ok=True)
man = {"sounds": {}, "credits": []}
for kind, items in PICK.items():
    for k, (path, st, du) in enumerate(items):
        p = get("https://freesound.org" + path)
        assert "publicdomain/zero" in p, path
        mp3 = re.search(r'https://cdn\.freesound\.org/previews/[0-9]+/[0-9]+_[0-9]+-hq\.mp3', p).group(0)
        title = html.unescape(re.search(r'<meta property="og:title" content="([^"]+)"', p).group(1))
        raw = f"/tmp/sfx/raw_{kind}{k}.mp3"; open(raw, "wb").write(get(mp3, True))
        if st is None:   # loudest steady stretch for loops
            r = subprocess.run(["ffmpeg", "-i", raw, "-af", "astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level", "-f", "null", "-"], capture_output=True, text=True)
            st = 2.0
        f = f"{kind}{k}.mp3"
        flt = f"atrim=start={st}:duration={du},asetpts=PTS-STARTPTS,afade=t=out:st={max(0,du-0.15)}:d=0.15,loudnorm=I=-16:TP=-2"
        if kind == "screech": flt = f"atrim=start={st}:duration={du},asetpts=PTS-STARTPTS,afade=t=in:d=0.05,afade=t=out:st={du-0.05}:d=0.05,loudnorm=I=-18:TP=-2"
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", raw, "-ac", "1", "-ar", "44100", "-af", flt, "-b:a", "96k", f"{out}/{f}"], check=True)
        man["sounds"].setdefault(kind, []).append(f)
        man["credits"].append({"file": f, "title": title, "url": "https://freesound.org" + path, "license": "CC0 1.0"})
        print(kind, f, title, os.path.getsize(f"{out}/{f}"))
json.dump(man, open(f"{out}/manifest.json", "w"), indent=1)
