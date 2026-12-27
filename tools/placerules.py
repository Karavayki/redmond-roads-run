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

def keep(nm, cat, conf, osx, brand, srcs, extra=()):
    """(name, is_food) for a place that may go in, else (None, why it was left out). extra: more categories allowed
    (they still need two sources or a brand, and a name that is not a person's)."""
    if not nm or not nm.get("primary") or (conf or 0) < 0.6 or osx in ("permanently_closed", "temporarily_closed"): return None, "no name / low confidence / closed"
    name = nm["primary"].strip()[:48]
    food = cat in FOOD_CATS
    if not food and cat not in DEST_CATS and cat not in extra: return None, "category not on the public list"
    if re.search(r"cigar|tobacco|vape|vapor|smoke|hookah|cannabis|marijuana|dispensary|liquor", name, re.I): return None, "tobacco, cannabis or liquor shop"
    has_brand = bool(brand and (brand.get("names") or {}).get("primary"))
    if personish(name) and not has_brand: return None, "looks like a person's name"
    # a shop or business must be confirmed by two sources or be a known brand (business registries alone can list home offices)
    nsrc = len({s_["dataset"] for s_ in (srcs or []) if not s_["dataset"].lower().startswith("overture")})
    if not food and cat not in CIVIC and not has_brand and nsrc < 2: return None, "only one source and no brand"
    return name, food
