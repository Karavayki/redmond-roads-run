"""Which Overture places may go into the game, by name and category (shared by bake.py and signbake.py).

Only public-facing places, and nothing that names a private person: an allow-list of categories (food; parks,
schools, shops, venues, company offices and the like). Health, personal-service, legal, real-estate and other
practitioners are left out; names that look like a person's name, or carry a credential or title, are dropped; a
shop or business must be confirmed by two sources or be a known brand (registries alone can list home offices).
"""
import re
FOOD_CATS = {"restaurant", "casual_eatery", "coffee_shop", "cafe", "fast_food_restaurant", "bar", "brewery", "winery",
             "food_and_beverage_store", "convenience_store", "non_alcoholic_beverage_venue", "smoothie_juice_bar",
             "food_truck_stand", "food_court", "food_service", "food_and_drink", "farmers_market"}
DEST_CATS = {"park", "playground", "dog_park", "skate_park", "golf_course", "sport_field", "sport_court", "stadium_arena",
             "sports_complex", "community_center", "library", "museum", "art_gallery", "movie_theater", "performing_arts_venue",
             "theatre_venue", "music_venue", "event_venue", "elementary_school", "middle_school", "high_school",
             "college_university", "campus_building", "hotel", "shopping_mall", "shopping", "department_store",
             "warehouse_club_store", "discount_store", "electronics_store", "sporting_goods_store", "hardware_home_and_garden_store",
             "books_music_and_video_store", "toys_and_games_store", "arts_crafts_and_hobby_store", "flowers_and_gifts_store",
             "office_supply_store", "fashion_and_apparel_store", "animal_and_pet_store", "gym", "fitness_studio",
             "government_office", "fire_station", "police_station", "train_station",
             "public_transit_facility_or_service", "hospital", "arcade", "amusement_park", "auto_dealer", "gas_station",
             "bank_or_credit_union", "pharmacy_and_drug_store", "cultural_center", "fairgrounds", "beach", "nature_reserve",
             "sport_or_recreation_club", "swimming_pool", "skating_rink", "gaming_venue", "makerspace", "courthouse",
             "vehicle_parts_store", "second_hand_store", "specialty_store", "musical_instrument_and_pro_audio_store"}
CRED = re.compile(r"(^|[\s,.(])(md|m\.d|dds|dmd|do|dc|nd|np|pa|pa-c|rn|arnp|lmhc|lmft|licsw|lmt|lac|l\.ac|phd|psyd|cpa|cfp|esq|jd|"
                  r"mr|mrs|ms|dr|miss|realtor|broker|agent|insurance|attorney|lawyer|dentist|counsel+ing|therap\w*|coach|consult\w*|"
                  r"photography|tutor\w*|massage|chiropract\w*|acupunct\w*|psych\w*|clinic|dds|ccc-slp|slp)([\s,.)]|$)", re.I)
BIZ = set("""cafe café coffee espresso tea pizza pizzeria grill kitchen bistro deli bakery bagel donut doughnut burger burgers
taco tacos taqueria sushi ramen pho noodle noodles thai indian chinese japanese korean mexican italian greek
restaurant bar pub tavern brewery winery market foods food mart store shop shoppe park school elementary middle high
academy college library center centre museum theater theatre cinema gallery hall field fields court pool club gym
fitness studio hotel inn suites mall plaza station church temple bank credit union pharmacy drug dealer motors auto
cars company co inc llc corporation corp group systems software technologies technology labs lab services solutions
games express house garden gardens farm farms creamery smoothie juice kebab bbq barbecue steakhouse seafood
cuisine eatery diner cantina chocolate cookies cookie cake cakes dumpling dumplings wok curry biryani boba poke
""".split())
def personish(name):
    if CRED.search(name): return True
    toks = re.findall(r"[A-Za-zÀ-ÿ'’.-]+", name)
    if any(ch.isdigit() for ch in name) or "&" in name: return False
    if 2 <= len(toks) <= 4 and all(t[0].isupper() for t in toks) and not any(t.lower().strip(".'’") in BIZ for t in toks):
        return True
    return False

CIVIC = {"park", "playground", "dog_park", "skate_park", "golf_course", "sport_field", "sport_court", "stadium_arena", "sports_complex", "community_center", "library", "museum", "elementary_school", "middle_school", "high_school", "college_university", "fire_station", "police_station", "train_station", "government_office", "courthouse", "beach", "nature_reserve", "fairgrounds", "shopping_mall", "hospital", "public_transit_facility_or_service", "cultural_center", "swimming_pool"}

ACRONYMS = {"REI", "AMC", "UPS", "CVS", "USPS", "IHOP", "KFC", "BMW", "GNC", "DSW", "PCC", "QFC", "BJS", "TJ", "USA", "LA", "NW", "NE", "WA", "AT", "LG", "HP", "IKEA"}
SMALL = {"of", "the", "and", "at", "on", "in", "by", "for", "to", "a", "an"}
LEGAL = re.compile(r"[\s,]+(l\.?l\.?c\.?|inc\.?|incorporated|corp\.?|corporation|co\.|ltd\.?|l\.?l\.?p\.?|p\.?l\.?l\.?c\.?|p\.?s\.?)$", re.I)
def tidy_name(name):
    """A company-register name as people see it on the shop, or None when it is only a register entry:
    "Karsons Redmond Llc Dba Subway 56349" -> "Subway", "Pho Hanoi Llc" -> "Pho Hanoi", "ASIANA BISTRO" -> "Asiana
    Bistro", "FASTB LLC 2708958" -> None (a register number, no shop name)."""
    n = " ".join(name.split())
    m = re.search(r"\b(?:dba|d/b/a|d\.b\.a\.?)\s+(.+)$", n, re.I)
    if m: n = re.sub(r"\s*#?\s*\d{3,}$", "", m.group(1)).strip()     # the trading name, without its store number
    elif re.search(r"\b\d{5,}\b", n) and LEGAL.search(re.sub(r"\s*\d{5,}$", "", n)): return None
    n = re.sub(r"\s+#\s*\d+$|\s+\d{4,}$", "", n)     # a branch number: "7-Eleven 23456", "Starbucks #1234"
    prev = None
    while prev != n:
        prev = n; m2 = LEGAL.sub("", n).strip(" ,-")
        if not re.search(r"(&|\band)$", m2, re.I): n = m2     # "Pasta & Co." keeps its "Co."
    if not n or re.fullmatch(r"(redmond|bellevue|kirkland|woodinville|sammamish|duvall|carnation)(,?\s*(wa|washington))?", n, re.I): return None   # a town, not a shop
    letters = [c for c in n if c.isalpha()]
    words = n.split()   # all capitals: "ASIANA BISTRO" -> "Asiana Bistro", "HOTWORX" -> "Hotworx"; a short single word (ARCO, BECU) is a brand's own spelling
    if letters and all(c.isupper() for c in letters) and (len(words) > 1 and any(len(re.sub(r"[^A-Za-z]", "", w)) >= 4 for w in words) or len(letters) >= 6):
        def word(w, first):
            core = re.sub(r"[^A-Za-z]", "", w)
            if core in ACRONYMS or not core: return re.sub(r"'S$", "'s", w)    # BJ'S -> BJ's
            if core.lower() in SMALL and not first: return w.lower()
            if len(core) <= 2 or not re.search(r"[AEIOUY]", core): return w      # NW, 76, QFC
            return w[0] + w[1:].lower()
        n = " ".join(word(w, i == 0) for i, w in enumerate(n.split()))
    return n

def short_name(n):
    """A name short enough for a sign or the order line, cut where the name itself breaks, never inside a word:
    "Jack's BBQ & Steakhouse - Bellevue | Redmond" -> "Jack's BBQ & Steakhouse", "BMW of Bellevue, Certified
    Collision Repair Center" -> "BMW of Bellevue"."""
    n = re.split(r"\s+\|\s+|:\s+|\s+/\s+|\s+\(", n)[0].strip()          # a note after "|", ":", "/" or "(" is never the name
    if len(n) > 40:
        for sep in (r"\s+[-–]\s+", r",\s+"):
            head = re.split(sep, n)[0].strip()
            if len(head) >= 4: n = head
    if len(n) > 48:
        cut = n[:49].rsplit(" ", 1)[0]
        n = re.sub(r"(\s+(&|and|of|the|at|for|in|on|by|to|a|an|[-–,]))+$", "", cut, flags=re.I).strip(" ,-–")
    return n

def small_words(n):
    """Short joining words in lower case, as a shop writes them: "City Of Sammamish" -> "City of Sammamish" (done after the
    person-name test, which reads the capitals)."""
    w = n.split()
    return " ".join(x.lower() if i and i < len(w) - 1 and x.lower() in SMALL and x[0].isupper() and x[1:].islower() else x for i, x in enumerate(w))

CHARITY = {"charity_organization", "social_or_community_service", "food_bank", "donation_center", "non_profit_organization", "civic_organization"}
base_name = lambda n: re.split(r"\s+[-–]\s+", tidy_name(n) or n)[0].strip().lower()
def charities(names, taxonomies):
    """Names (before " - Branch") that Overture also lists as a charity or community service: "Hopelink - Kirkland",
    filed as a juice bar, is the food bank's branch, not somewhere to pick up takeout."""
    out = set()
    for nm, tx in zip(names, taxonomies):
        if nm and nm.get("primary") and tx and (tx.get("primary") in CHARITY or set(tx.get("hierarchy") or []) & CHARITY):
            out.add(base_name(nm["primary"]))
    return out

def keep(nm, cat, conf, osx, brand, srcs, extra=(), charity=frozenset()):
    """(name, is_food) for a place that may go in, else (None, why it was left out). extra: more categories allowed
    (they still need two sources or a brand, and a name that is not a person's)."""
    if not nm or not nm.get("primary") or (conf or 0) < 0.6 or osx in ("permanently_closed", "temporarily_closed"): return None, "no name / low confidence / closed"
    name = tidy_name(nm["primary"])
    if not name: return None, "a register entry or a town, no shop name"
    name = short_name(name)
    if re.search(r"[^\W\d_]", name) and not re.search(r"[A-Za-z]", name): return None, "no name in Latin letters"   # (the town's own entry in Chinese; "76" stays)
    food = cat in FOOD_CATS
    if food and base_name(name) in charity: return None, "a charity filed as food"
    if not food and cat not in DEST_CATS and cat not in extra: return None, "category not on the public list"
    if re.search(r"cigar|tobacco|vape|vapor|smoke|hookah|cannabis|marijuana|dispensary|liquor", name, re.I): return None, "tobacco, cannabis or liquor shop"
    has_brand = bool(brand and (brand.get("names") or {}).get("primary"))
    if personish(name) and not has_brand: return None, "looks like a person's name"
    # a shop or business must be confirmed by two sources or be a known brand (business registries alone can list home offices)
    nsrc = len({s_["dataset"] for s_ in (srcs or []) if not s_["dataset"].lower().startswith("overture")})
    if not food and cat not in CIVIC and not has_brand and nsrc < 2: return None, "only one source and no brand"
    return small_words(name), food
