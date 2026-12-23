#!/usr/bin/env python3
"""
Builds the unified data files for Fun Facts Daily Hub (ffd-hub/public/data/):
  - episodes.json         (415 episodes with 11-category tags, factoids, related links, globe pins, trivia)
  - playlists.json        (11 Instant Category Playlists + 6 Offbeat/Vibe Playlists)
  - two-truths.json       (Curated Fact-or-Fiction sets linked to real episodes)
  - news-you-can-use.json (Practical life/science/food/everyday tips linked to real episodes)
  - world-land.json       (Offline-bundled simplified world landmass polygons for 3D Global Explorer)
"""

import json
import os
import re
from collections import Counter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
HUB_DATA = os.path.join(ROOT, "ffd-hub", "public", "data")
QUESTIONS_PATH = os.path.join(ROOT, "public", "data", "questions.json")
PUZZLES_PATH = os.path.join(ROOT, "five-clues", "public", "data", "puzzles.json")

os.makedirs(HUB_DATA, exist_ok=True)

# 11 Instant Playlist Categories requested by Kyle
CATEGORY_RULES = [
    (
        "Food",
        r"\b(food|gum|jell-o|jello|stuffing|toast|avocado|root beer|orange|carrot|pizza|yogurt|kiwifruit|school lunch|cotton candy|coffee|grilled cheese|peanut butter|pistachio|jelly bean|hershey|macaroni|pancake|donut|sushi|taco|potato chip|pretzel|hamburger|meatloaf|mushroom|shamrock shake|dr pepper|cookie|egg|gingerbread|hot cocoa|thanksgiving|pie|pickle|chili|pumpkin|cake|banana|cheese|apple|bread|barbecue|chocolate|hot dog|ketchup|candy|maple syrup|culinary|snack|recipe|drink|beverage|spice)\b",
    ),
    (
        "Animals",
        r"\b(animal|arctic fox|narwhal|fiona|jimothy|raccoon|zebra|squid|horse|cat|shrimp|hedgehog|corgi|komodo|kangaroo|skunk|tyrannosaurus|crab|kiwi \(birds\)|snail|shark|klipspringer|sea pig|owl|beetle|crow|lion|ant|otter|pug|manatee|jellyfish|sea jellies|panda|butterfly|butterflies|lobster|platypus|frog|chameleon|rhinoceros|spider|giraffe|fox|reindeer|turtle|tardigrade|turkey|squirrel|koala|mice|dolphin|hippo|honey bee|whale|wombat|dog|sloth|bald eagle|bat|octopus|bear|axolotl|flamingo|barrier reef|coral reef|wildlife|dinosaur)\b",
    ),
    (
        "Space",
        r"\b(space|james webb|apollo 13|solar system|dark matter|satellite|asteroid|international space station|neptune|uranus|saturn|jupiter|mercury|venus|mars|the moon|the sun|mae jemison|nasa|aurora borealis|northern lights|planet|astronomy|telescope|cosmos|orbit|star)\b",
    ),
    (
        "Music",
        r"\b(music|the bass|franz liszt|lisztomania|maracas|auld lang syne|beatles|piano|drums|dolly parton|cello|guitar|beach boys|symphony|song|composer|instrument|melody|orchestra|rock and roll)\b",
    ),
    (
        "The Human Body",
        r"\b(menstruation|nervous system|gustatory|blood cell|dna|sense of vision|olfactory|auditory|poop|your hair|your senses|circulatory system|digestive system|cells|your eyes|your skin|sleep|your bones|human brain|medical treatment|body|neuron|organ|heart|lungs|taste|smell)\b",
    ),
    (
        "Everyday Objects",
        r"\b(gum|trains|clock|batteries|battery|email|washing machine|duct tape|chalk|eraser|toothbrush|microwave|paper clip|shower|glitter|vacuum|dishwasher|dishes and utensils|toilet|paper|soap|pencil|bicycle|crayon|shoe|car|cars|tv|radio|money|magnet|accidental inventions|casio|lego|nerf|barbie|needoh|garden gnome|chess|ouija)\b",
    ),
    (
        "People",
        r"\b(andy warhol|robert smalls|kid inventors|r\.l\. stine|thomas edison|agatha christie|timothy dexter|mary anning|grote reber|overlooked scientists|salvador dal|emperor norton|barack obama|claude shannon|franz liszt|nikola tesla|abraham lincoln|king tut|theodore roosevelt|sabrina gonzalez|mr\. rogers|martin luther king|buddha|archimedes|bob ross|aristotle|dolly parton|buster keaton|people who defied|albert einstein|william shakespeare|george washington|hokusai|isaac newton|cleopatra|mae jemison|benjamin franklin|leonardo da vinci|heroes|papacy)\b",
    ),
    (
        "Art",
        r"\b(andy warhol|art|impressionism|sistine chapel|mona lisa|chalk|odyssey|salvador dal|manga|lord of the flies|stupa|ryoan-ji|lascaux|glitter|palais id|paint|alhambra|nazca|longmen grottoes|spirit photography|bob ross|clay and ceramics|shakespeare|taj mahal|hokusai|crayons|leonardo da vinci|museum|sculpture|painting|architecture|fresco)\b",
    ),
    (
        "Geography",
        r"\b(rapa nui|easter island|svalbard|puerto princesa|salem, massachusetts|lake hillier|arenal volcano|ha long bay|montezuma castle|blarney stone|ozarks|mammoth cave|surtsey|neuschwanstein|pitch lake|galapagos|antigua|niagra|niagara|death valley|mount roraima|yellowstone|mount everest|dead sea|stockholm|outback|mont saint-michel|harbin|north pole|oceans|mountains|venice|transylvania|sand|barrier reef|tokyo|grand canyon|antarctica|chicago|amazon rainforest|angkor wat|sydney opera house|eiffel tower|machu picchu|volcano|island|river|cave|national park|continent)\b",
    ),
    (
        "History",
        r"\b(vikings|human rights|greek mythology|wampanoag|word \"cool\"|trains|history|mayflower|kush|aztec|rosetta stone|black sox|apollo 13|alcatraz|alphabet|magna carta|ancient|first road trip|washington monument|hershey|ninja|marine corps|tower of london|king tut|versailles|tikal|stonehenge|pompeii|mythology|christmas|hanukkah|thanksgiving|military|edmund fitzgerald|oak island|olmec|great wall|castle|rome|petra|public schools|moai|fireworks|statue of liberty|mesopotamia|terracotta|cinco de mayo|pyramids|election|witch|salem|labor union|winter olympics)\b",
    ),
    (
        "Science",
        r"\b(ice|trains|menstruation|science|bioluminescence|nervous system|svalbard|batteries|email|flood|dna|james webb|washing machine|vision|dayglo|solar system|olfactory|auditory|x-ray|microwave|ecological|solar power|dark matter|vacuum|diamond|gardening|fire|satellite|pi\b|ai\b|gold|silver|bronze|asteroid|kindness|circulatory|probability|digestive|volcano|aurora|rock|snow|coniferous|deciduous|tardigrade|electricity|cell|time|water|math|lightning|sleep|steam|magnet|soap|cloud|coral reef|nasa|accidental inventions|brain|units of measurement)\b",
    ),
]

# Geographic Pins for 3D Global Explorer (title substring -> location metadata)
GEO_PINS = [
    ("Mayflower", {"name": "Plymouth, Massachusetts", "region": "North America", "lat": 41.958, "lng": -70.667}),
    ("Svalbard Global Seed Vault", {"name": "Svalbard, Norway", "region": "Europe & Arctic", "lat": 78.236, "lng": 15.491}),
    ("Puerto Princesa", {"name": "Palawan, Philippines", "region": "Asia", "lat": 10.193, "lng": 118.926}),
    ("Salem, Massachusetts", {"name": "Salem, Massachusetts", "region": "North America", "lat": 42.519, "lng": -70.896}),
    ("Lake Hillier", {"name": "Middle Island, Australia", "region": "Oceania", "lat": -34.095, "lng": 123.203}),
    ("Ancient Kingdom of Kush", {"name": "Meroë, Sudan", "region": "Africa", "lat": 16.938, "lng": 33.749}),
    ("Arenal Volcano", {"name": "Arenal, Costa Rica", "region": "North America", "lat": 10.463, "lng": -84.703}),
    ("Aztecs", {"name": "Tenochtitlan, Mexico", "region": "North America", "lat": 19.433, "lng": -99.133}),
    ("Rosetta Stone", {"name": "Rashid (Rosetta), Egypt", "region": "Africa", "lat": 31.404, "lng": 30.416}),
    ("Komodo Dragons", {"name": "Komodo Island, Indonesia", "region": "Asia", "lat": -8.559, "lng": 119.488}),
    ("Kangaroos", {"name": "Australian Bush", "region": "Oceania", "lat": -27.5, "lng": 141.0}),
    ("Alcatraz", {"name": "San Francisco Bay, USA", "region": "North America", "lat": 37.827, "lng": -122.423}),
    ("Ha Long Bay", {"name": "Quang Ninh, Vietnam", "region": "Asia", "lat": 20.910, "lng": 107.184}),
    ("Sistine Chapel", {"name": "Vatican City, Italy", "region": "Europe & Arctic", "lat": 41.903, "lng": 12.454}),
    ("Montezuma Castle", {"name": "Camp Verde, Arizona", "region": "North America", "lat": 34.611, "lng": -111.835}),
    ("Theft of the Mona Lisa", {"name": "Paris, France", "region": "Europe & Arctic", "lat": 48.861, "lng": 2.337}),
    ("Japanese Spider Crab", {"name": "Suruga Bay, Japan", "region": "Asia", "lat": 34.85, "lng": 138.55}),
    ("Blarney Stone", {"name": "County Cork, Ireland", "region": "Europe & Arctic", "lat": 51.929, "lng": -8.571}),
    ("Kiwi (Birds)", {"name": "North Island, New Zealand", "region": "Oceania", "lat": -38.685, "lng": 176.070}),
    ("Magna Carta", {"name": "Runnymede, England", "region": "Europe & Arctic", "lat": 51.444, "lng": -0.564}),
    ("the Ozarks", {"name": "Ozark Mountains, USA", "region": "North America", "lat": 36.65, "lng": -93.20}),
    ("Mammoth Cave", {"name": "Kentucky, USA", "region": "North America", "lat": 37.187, "lng": -86.100}),
    ("Surtsey Island", {"name": "Surtsey, Iceland", "region": "Europe & Arctic", "lat": 63.303, "lng": -20.605}),
    ("Neuschwanstein Castle", {"name": "Bavaria, Germany", "region": "Europe & Arctic", "lat": 47.557, "lng": 10.749}),
    ("Washington Monument", {"name": "Washington, D.C., USA", "region": "North America", "lat": 38.889, "lng": -77.035}),
    ("Pitch Lake", {"name": "La Brea, Trinidad & Tobago", "region": "South America", "lat": 10.233, "lng": -61.628}),
    ("Galapagos Islands", {"name": "Galápagos, Ecuador", "region": "South America", "lat": -0.954, "lng": -90.966}),
    ("Antigua", {"name": "Antigua, Caribbean", "region": "North America", "lat": 17.074, "lng": -61.817}),
    ("Niagra Falls", {"name": "Niagara Falls, US/Canada", "region": "North America", "lat": 43.082, "lng": -79.074}),
    ("Ninjas", {"name": "Iga Province, Japan", "region": "Asia", "lat": 34.769, "lng": 136.131}),
    ("Great Stupa at Sanchi", {"name": "Sanchi, India", "region": "Asia", "lat": 23.479, "lng": 77.739}),
    ("Death Valley", {"name": "Death Valley, California", "region": "North America", "lat": 36.680, "lng": -117.562}),
    ("Mount Roraima", {"name": "Mount Roraima, Venezuela", "region": "South America", "lat": 5.143, "lng": -60.762}),
    ("Tower of London", {"name": "London, England", "region": "Europe & Arctic", "lat": 51.508, "lng": -0.076}),
    ("Yellowstone", {"name": "Yellowstone, Wyoming", "region": "North America", "lat": 44.428, "lng": -110.588}),
    ("Mount Everest", {"name": "Himalayas, Nepal/Tibet", "region": "Asia", "lat": 27.988, "lng": 86.925}),
    ("Pandas", {"name": "Sichuan, China", "region": "Asia", "lat": 30.98, "lng": 103.52}),
    ("Ryoan-ji", {"name": "Kyoto, Japan", "region": "Asia", "lat": 35.034, "lng": 135.718}),
    ("King Tut", {"name": "Valley of the Kings, Egypt", "region": "Africa", "lat": 25.740, "lng": 32.601}),
    ("Palace of Versailles", {"name": "Versailles, France", "region": "Europe & Arctic", "lat": 48.805, "lng": 2.120}),
    ("Tikal", {"name": "Petén, Guatemala", "region": "North America", "lat": 17.222, "lng": -89.623}),
    ("Dead Sea", {"name": "Dead Sea, Jordan/Israel", "region": "Asia", "lat": 31.559, "lng": 35.473}),
    ("Lascaux Cave Art", {"name": "Dordogne, France", "region": "Europe & Arctic", "lat": 45.054, "lng": 1.170}),
    ("Stockholm, Sweden", {"name": "Stockholm, Sweden", "region": "Europe & Arctic", "lat": 59.329, "lng": 18.068}),
    ("Platypuses", {"name": "Tasmania, Australia", "region": "Oceania", "lat": -42.04, "lng": 146.80}),
    ("Palais Idéal", {"name": "Hauterives, France", "region": "Europe & Arctic", "lat": 45.256, "lng": 5.028}),
    ("Australian Outback", {"name": "Uluru / Red Centre, Australia", "region": "Oceania", "lat": -25.344, "lng": 131.036}),
    ("Stonehenge", {"name": "Wiltshire, England", "region": "Europe & Arctic", "lat": 51.179, "lng": -1.826}),
    ("Pompeii", {"name": "Pompeii, Italy", "region": "Europe & Arctic", "lat": 40.746, "lng": 14.498}),
    ("Giraffes", {"name": "Serengeti, Tanzania", "region": "Africa", "lat": -2.333, "lng": 34.833}),
    ("Mont Saint-Michel", {"name": "Normandy, France", "region": "Europe & Arctic", "lat": 48.636, "lng": -1.511}),
    ("the Alhambra", {"name": "Granada, Spain", "region": "Europe & Arctic", "lat": 37.176, "lng": -3.588}),
    ("Aurora Borealis", {"name": "Tromsø, Norway", "region": "Europe & Arctic", "lat": 69.649, "lng": 18.955}),
    ("Harbin International Ice", {"name": "Harbin, China", "region": "Asia", "lat": 45.803, "lng": 126.535}),
    ("North Pole", {"name": "Arctic Ocean / North Pole", "region": "Europe & Arctic", "lat": 86.0, "lng": 0.0}),
    ("Nazca Lines", {"name": "Nazca Desert, Peru", "region": "South America", "lat": -14.739, "lng": -75.130}),
    ("Venice, Italy", {"name": "Venice, Italy", "region": "Europe & Arctic", "lat": 45.440, "lng": 12.315}),
    ("Edmund Fitzgerald", {"name": "Lake Superior, US/Canada", "region": "North America", "lat": 46.998, "lng": -85.110}),
    ("Longmen Grottoes", {"name": "Luoyang, China", "region": "Asia", "lat": 34.556, "lng": 112.469}),
    ("Transylvania", {"name": "Transylvania, Romania", "region": "Europe & Arctic", "lat": 46.542, "lng": 24.557}),
    ("Great Barrier Reef", {"name": "Queensland, Australia", "region": "Oceania", "lat": -18.287, "lng": 147.699}),
    ("Oak Island", {"name": "Nova Scotia, Canada", "region": "North America", "lat": 44.513, "lng": -64.294}),
    ("Olmecs", {"name": "Veracruz, Mexico", "region": "North America", "lat": 17.95, "lng": -94.85}),
    ("Koalas", {"name": "New South Wales, Australia", "region": "Oceania", "lat": -32.2, "lng": 150.5}),
    ("Great Wall of China", {"name": "Badaling, China", "region": "Asia", "lat": 40.431, "lng": 116.570}),
    ("Tokyo, Japan", {"name": "Tokyo, Japan", "region": "Asia", "lat": 35.676, "lng": 139.650}),
    ("Grand Canyon", {"name": "Grand Canyon, Arizona", "region": "North America", "lat": 36.106, "lng": -112.113}),
    ("Hippos", {"name": "Okavango Delta, Botswana", "region": "Africa", "lat": -19.28, "lng": 22.85}),
    ("Ancient Rome", {"name": "Rome, Italy", "region": "Europe & Arctic", "lat": 41.890, "lng": 12.492}),
    ("Antarctica", {"name": "South Pole, Antarctica", "region": "Antarctica", "lat": -78.5, "lng": 25.0}),
    ("Petra", {"name": "Ma'an, Jordan", "region": "Asia", "lat": 30.328, "lng": 35.444}),
    ("Chicago", {"name": "Chicago, Illinois", "region": "North America", "lat": 41.878, "lng": -87.629}),
    ("Taj Mahal", {"name": "Agra, India", "region": "Asia", "lat": 27.175, "lng": 78.042}),
    ("Amazon Rainforest", {"name": "Manaus, Brazil", "region": "South America", "lat": -3.119, "lng": -60.021}),
    ("Moai of Rapa Nui", {"name": "Easter Island, Chile", "region": "South America", "lat": -27.112, "lng": -109.349}),
    ("Statue of Liberty", {"name": "New York Harbor, USA", "region": "North America", "lat": 40.689, "lng": -74.044}),
    ("Angkor Wat", {"name": "Siem Reap, Cambodia", "region": "Asia", "lat": 13.412, "lng": 103.867}),
    ("Mesopotamia", {"name": "Babylon, Iraq", "region": "Asia", "lat": 32.536, "lng": 44.420}),
    ("Sydney Opera House", {"name": "Sydney, Australia", "region": "Oceania", "lat": -33.856, "lng": 151.215}),
    ("Terracotta Army", {"name": "Xi'an, China", "region": "Asia", "lat": 34.384, "lng": 109.278}),
    ("Eiffel Tower", {"name": "Paris, France", "region": "Europe & Arctic", "lat": 48.858, "lng": 2.294}),
    ("Machu Picchu", {"name": "Cusco Region, Peru", "region": "South America", "lat": -13.163, "lng": -72.545}),
    ("Egyptian Pyramids", {"name": "Giza, Egypt", "region": "Africa", "lat": 29.979, "lng": 31.134}),
    ("Zebras", {"name": "Maasai Mara, Kenya", "region": "Africa", "lat": -1.406, "lng": 35.018}),
    ("Lions", {"name": "Kruger, South Africa", "region": "Africa", "lat": -24.01, "lng": 31.48}),
    ("Klipspringers", {"name": "Cape Mountains, South Africa", "region": "Africa", "lat": -33.92, "lng": 18.86}),
    ("Axolotls", {"name": "Lake Xochimilco, Mexico", "region": "North America", "lat": 19.263, "lng": -99.103}),
    ("Maple Syrup", {"name": "Quebec, Canada", "region": "North America", "lat": 46.813, "lng": -71.208}),
    ("Wombats", {"name": "Victoria, Australia", "region": "Oceania", "lat": -37.81, "lng": 144.96}),
    ("the Odyssey", {"name": "Ithaca, Greece", "region": "Europe & Arctic", "lat": 38.366, "lng": 20.718}),
    ("Aristotle", {"name": "Athens, Greece", "region": "Europe & Arctic", "lat": 37.983, "lng": 23.727}),
    ("Cleopatra", {"name": "Alexandria, Egypt", "region": "Africa", "lat": 31.200, "lng": 29.918}),
    ("Arctic Foxes", {"name": "Westfjords, Iceland", "region": "Europe & Arctic", "lat": 65.800, "lng": -22.800}),
    ("Human Rights Day", {"name": "Paris, France (1948 UN)", "region": "Europe & Arctic", "lat": 48.862, "lng": 2.288}),
    ("Narwhals", {"name": "Baffin Bay, Arctic", "region": "North America", "lat": 72.500, "lng": -67.000}),
    ("Vikings", {"name": "L'Anse aux Meadows, Canada", "region": "North America", "lat": 51.596, "lng": -55.533}),
    ("Fiona the Hippo", {"name": "Cincinnati, Ohio", "region": "North America", "lat": 39.144, "lng": -84.508}),
    ("JELL-O", {"name": "LeRoy, New York", "region": "North America", "lat": 42.978, "lng": -77.987}),
    ("Greek Mythology", {"name": "Mount Olympus, Greece", "region": "Europe & Arctic", "lat": 40.085, "lng": 22.358}),
    ("Rapa Nui/Easter Island", {"name": "Rapa Nui, Chile", "region": "South America", "lat": -27.125, "lng": -109.349}),
    ("Jimothy", {"name": "Ballard, Seattle, USA", "region": "North America", "lat": 47.669, "lng": -122.385}),
    ("Wampanoag People", {"name": "Mashpee, Massachusetts", "region": "North America", "lat": 41.649, "lng": -70.481}),
]

STOPWORDS = {
    "fun", "facts", "about", "the", "and", "your", "for", "with", "that", "from",
    "this", "into", "were", "have", "they", "their", "what", "when", "where",
    "which", "more", "than", "over", "most", "episode", "daily", "of", "in",
    "to", "a", "an", "on", "at", "by", "is", "are", "was", "as", "or", "be",
    "family", "friday", "how", "why", "can", "all", "its", "one", "two",
}


def clean_topic(title: str) -> str:
    t = re.sub(r"^(?:100th Episode!\s*)?(?:Family Fun Friday\s*\|\s*)?Fun Facts About\s+(?:the\s+)?", "", title, flags=re.I)
    return t.strip() or title.strip()


def extract_keywords(ep: dict, topic: str, cats: list) -> list:
    blob = " ".join([
        ep.get("title", ""),
        topic,
        ep.get("category", ""),
        " ".join(cats),
        ep.get("explanation", ""),
        ep.get("question", ""),
    ]).lower()
    words = re.findall(r"[a-z]{3,}", blob)
    counts = Counter(w for w in words if w not in STOPWORDS)
    return [w for w, _ in counts.most_common(18)]


def assign_categories(ep: dict) -> list:
    title_l = ep.get("title", "").lower()
    full_l = f"{title_l} {ep.get('explanation', '').lower()} {ep.get('category', '').lower()}"
    cats = []
    for cat, pattern in CATEGORY_RULES:
        if re.search(pattern, title_l, flags=re.I):
            cats.append(cat)
    if not cats:
        # Map legacy category cleanly
        legacy = ep.get("category", "")
        legacy_map = {
            "Foods": "Food",
            "Animals": "Animals",
            "Art": "Art",
            "Science": "Science",
            "Geography": "Geography",
            "History": "History",
            "Biographies": "People",
            "Pop Culture": "History",
        }
        cats.append(legacy_map.get(legacy, "Science"))
    # Add secondary tags if strong match in full text
    for cat, pattern in CATEGORY_RULES:
        if cat not in cats and len(re.findall(pattern, full_l, flags=re.I)) >= 2:
            cats.append(cat)
    return cats[:3]


def find_location(title: str):
    tl = title.lower()
    for needle, loc in GEO_PINS:
        if needle.lower() in tl:
            return loc
    return None


def main():
    questions = json.load(open(QUESTIONS_PATH, "r", encoding="utf-8"))
    puzzles = json.load(open(PUZZLES_PATH, "r", encoding="utf-8"))
    puzzles_by_guid = {p["guid"]: p for p in puzzles}

    episodes = []
    for idx, q in enumerate(questions):
        guid = q["guid"]
        puz = puzzles_by_guid.get(guid, {})
        topic = puz.get("topic") or clean_topic(q["title"])
        cats = assign_categories(q)
        loc = find_location(q["title"])

        # Choose the clearest, punchiest factoid (prefer funTakeaway if substantial, else explanation)
        takeaway = (puz.get("funTakeaway") or "").strip()
        explanation = (q.get("explanation") or "").strip()
        factoid = explanation if len(explanation) >= 60 else (takeaway or explanation)
        short_fact = takeaway if len(takeaway) >= 40 else explanation

        ep = {
            "index": idx,
            "guid": guid,
            "title": q["title"],
            "topic": topic,
            "pubDate": q.get("pubDate", ""),
            "durationSec": int(q.get("durationSec") or 840),
            "artworkUrl": q.get("artworkUrl", ""),
            "audioUrl": q.get("audioUrl", ""),
            "appleUrl": q.get("appleUrl", ""),
            "primaryCategory": cats[0],
            "categories": cats,
            "legacyCategory": q.get("category", cats[0]),
            "cueSeconds": int(q.get("cueSeconds") or 120),
            "factoid": factoid,
            "shortFact": short_fact,
            "location": loc,
            "keywords": extract_keywords(q, topic, cats),
            "trivia": {
                "question": q["question"],
                "options": q["options"],
                "correctIndex": q["correctIndex"],
                "explanation": explanation,
                "cueSeconds": int(q.get("cueSeconds") or 120),
            },
        }
        if q.get("vaultBonus"):
            ep["vaultBonus"] = q["vaultBonus"]
        episodes.append(ep)

    # Precompute top 4 related episode guids for "Go further down the rabbit hole"
    kw_sets = [set(ep["keywords"]) for ep in episodes]
    cat_sets = [set(ep["categories"]) for ep in episodes]
    for i, ep in enumerate(episodes):
        scored = []
        for j, other in enumerate(episodes):
            if i == j:
                continue
            shared_kw = len(kw_sets[i] & kw_sets[j])
            shared_cat = len(cat_sets[i] & cat_sets[j])
            same_primary = 2 if ep["primaryCategory"] == other["primaryCategory"] else 0
            same_region = (
                2
                if ep["location"] and other["location"] and ep["location"]["region"] == other["location"]["region"]
                else 0
            )
            score = shared_kw * 3 + shared_cat * 2 + same_primary + same_region
            if score > 0:
                scored.append((score, -abs(i - j), other["guid"]))
        scored.sort(reverse=True)
        ep["relatedGuids"] = [g for _, _, g in scored[:4]]

    with open(os.path.join(HUB_DATA, "episodes.json"), "w", encoding="utf-8") as f:
        json.dump(episodes, f, indent=2, ensure_ascii=False)

    # Helper to find episode by title substring
    def find_ep(substr):
        s = substr.lower()
        for ep in episodes:
            if s in ep["title"].lower():
                return ep
        return None

    # Build playlists.json (11 Instant Categories + 6 Offbeat/Vibe Playlists)
    instant_categories = [
        {"id": "cat-food", "title": "Food", "icon": "🍕", "color": "#FF6B4A", "tagline": "Delicious origins, weird culinary lore & tasty science."},
        {"id": "cat-animals", "title": "Animals", "icon": "🐾", "color": "#FF9F1C", "tagline": "Wild adaptations, ocean oddities & lovable creatures."},
        {"id": "cat-history", "title": "History", "icon": "🏛️", "color": "#E76F51", "tagline": "Forgotten stories, ancient empires & surprising turning points."},
        {"id": "cat-science", "title": "Science", "icon": "🔬", "color": "#00A896", "tagline": "How the universe, nature & inventions actually work."},
        {"id": "cat-space", "title": "Space", "icon": "🚀", "color": "#5B5FE8", "tagline": "Planets, telescopes, astronauts & cosmic mysteries."},
        {"id": "cat-art", "title": "Art", "icon": "🎨", "color": "#C77DFF", "tagline": "Masterpieces, heists, architecture & creative rebels."},
        {"id": "cat-music", "title": "Music", "icon": "🎵", "color": "#FF4D8D", "tagline": "Instruments, legends & the history behind the beat."},
        {"id": "cat-geography", "title": "Geography", "icon": "🌍", "color": "#2EC4B6", "tagline": "Pink lakes, underground rivers & extraordinary places."},
        {"id": "cat-everyday", "title": "Everyday Objects", "icon": "💡", "color": "#F4A261", "tagline": "Hidden histories of things sitting right in your house."},
        {"id": "cat-people", "title": "People", "icon": "🌟", "color": "#3A86FF", "tagline": "Unsung pioneers, eccentric visionaries & icons."},
        {"id": "cat-body", "title": "The Human Body", "icon": "🧠", "color": "#EF476F", "tagline": "Nerves, senses, sleep & the marvels inside you."},
    ]
    for c in instant_categories:
        matching = [ep["guid"] for ep in episodes if c["title"] in ep["categories"]]
        c["episodeGuids"] = matching[:15]
        c["totalMatching"] = len(matching)
        c["type"] = "category"

    def pick_guids(titles):
        out = []
        for t in titles:
            ep = find_ep(t)
            if ep and ep["guid"] not in out:
                out.append(ep["guid"])
        return out

    shortest_eps = [ep["guid"] for ep in sorted(episodes, key=lambda e: e["durationSec"])[:10]]

    vibe_playlists = [
        {
            "id": "vibe-dinner-table",
            "title": "Dinner Table Starters",
            "icon": "🍽️",
            "color": "#FF7A00",
            "type": "vibe",
            "tagline": "Guaranteed conversation sparks for family dinner or road trips.",
            "episodeGuids": pick_guids([
                "Clocks", "Zebras", "Toast", "Duct Tape", "Svalbard Global Seed Vault",
                "Emperor Norton", "Mona Lisa", "Toothbrushes", "Accidental Inventions", "Pizza"
            ]),
        },
        {
            "id": "vibe-small-wonders",
            "title": "Small Wonders",
            "icon": "✨",
            "color": "#00BFA6",
            "type": "vibe",
            "tagline": "Our snappiest, shortest bite-sized episodes packed with big surprises.",
            "episodeGuids": shortest_eps,
        },
        {
            "id": "vibe-too-cool-for-school",
            "title": "Too Cool for School",
            "icon": "🎒",
            "color": "#3A86FF",
            "type": "vibe",
            "tagline": "Fresh insights into K–12 science, history, math & literature topics.",
            "episodeGuids": pick_guids([
                "Greek Mythology", "Vikings", "Wampanoag People", "Human Rights Day",
                "DNA", "Mayflower", "Magna Carta", "Your Nervous System",
                "Solar System", "Ancient Rome", "Fun Facts About Pi", "William Shakespeare",
                "Sir Isaac Newton", "Mesopotamia", "Egyptian Pyramids"
            ]),
        },
        {
            "id": "vibe-weird-food",
            "title": "Weird Food History",
            "icon": "🥨",
            "color": "#FF4D6D",
            "type": "vibe",
            "tagline": "Strange origins of gum, JELL-O, stuffing, ketchup, cotton candy & more.",
            "episodeGuids": pick_guids([
                "Fun Facts About Gum", "Fun Facts About JELL-O", "Fun Facts About Stuffing",
                "Ketchup", "Cotton Candy", "Root Beer", "Potato Chips", "Pretzels",
                "Dr Pepper", "Pickles", "Chocolate", "Cheese"
            ]),
        },
        {
            "id": "vibe-mind-blowing-nature",
            "title": "Mind-Blowing Nature",
            "icon": "🌋",
            "color": "#2EC4B6",
            "type": "vibe",
            "tagline": "Arctic foxes, narwhals, glowing oceans, pink lakes & moving desert rocks.",
            "episodeGuids": pick_guids([
                "Arctic Foxes", "Narwhals", "Fun Facts About Ice",
                "Bioluminescence", "Lake Hillier", "Tardigrades", "Sailing Stones",
                "Surtsey Island", "Octopuses", "Aurora Borealis", "Pitch Lake", "Axolotls"
            ]),
        },
        {
            "id": "vibe-objectively-awesome",
            "title": "Objectively Awesome",
            "icon": "📎",
            "color": "#FFB703",
            "type": "vibe",
            "tagline": "The amazing origins of everyday objects.",
            "episodeGuids": pick_guids([
                "Paper Clips", "Erasers", "Washing Machines", "Microwaves",
                "Batteries", "Email", "Dishwashers", "Pencils", "Soap", "Bicycles"
            ]),
        },
        {
            "id": "vibe-rabbit-hole",
            "title": "Midnight Rabbit Hole",
            "icon": "🐇",
            "color": "#7B2CBF",
            "type": "vibe",
            "tagline": "Eerie mysteries, secret living spaces, wild crimes & unexplained history.",
            "episodeGuids": pick_guids([
                "Ghosts", "Secret Living Spaces", "Oak Island", "Nazca Lines",
                "Wild Crimes", "Mysterious History", "Transylvania", "Spirit Photography",
                "Alcatraz", "Svalbard Global Seed Vault"
            ]),
        },
    ]

    # Ordered Space Exploration stops for "The Final Frontier" widget on Global Explorer
    space_specs = [
        ("the Sun", "The Sun", "☀️", "Star", "#FFB703"),
        ("Fun Facts About Mercury", "Mercury", "🪨", "Planet", "#A8A29E"),
        ("Fun Facts About Venus", "Venus", "🌕", "Planet", "#F59E0B"),
        ("the Moon", "The Moon", "🌙", "Moon", "#CBD5E1"),
        ("International Space Station", "ISS", "🛰️", "Orbit", "#38BDF8"),
        ("Fun Facts About Satellites", "Satellites", "📡", "Orbit", "#60A5FA"),
        ("Apollo 13", "Apollo 13", "🚀", "Mission", "#FB7185"),
        ("Dr. Mae Jemison", "Dr. Mae Jemison", "👩‍🚀", "Explorer", "#C084FC"),
        ("NASA Innovations", "NASA Tech", "🛸", "Mission", "#2DD4BF"),
        ("Fun Facts About Mars", "Mars", "🔴", "Planet", "#EF4444"),
        ("Fun Facts About Asteroids", "Asteroids", "☄️", "Belt", "#94A3B8"),
        ("Fun Facts About Jupiter", "Jupiter", "🟠", "Planet", "#F97316"),
        ("Fun Facts About Saturn", "Saturn", "🪐", "Planet", "#EAB308"),
        ("Fun Facts About Uranus", "Uranus", "🩵", "Planet", "#22D3EE"),
        ("Fun Facts About Neptune", "Neptune", "🔵", "Planet", "#3B82F6"),
        ("the Solar System", "Solar System", "🌌", "Overview", "#818CF8"),
        ("James Webb Space Telescope", "James Webb", "🔭", "Deep Space", "#FACC15"),
        ("Dark Matter", "Dark Matter", "🕳️", "Deep Space", "#A855F7"),
        ("Aurora Borealis", "Northern Lights", "✨", "Space Weather", "#34D399"),
    ]
    space_stops = []
    for needle, label, icon, group, color in space_specs:
        ep = find_ep(needle)
        if ep:
            space_stops.append({
                "guid": ep["guid"],
                "label": label,
                "icon": icon,
                "group": group,
                "color": color,
            })

    with open(os.path.join(HUB_DATA, "playlists.json"), "w", encoding="utf-8") as f:
        json.dump(
            {"categories": instant_categories, "vibes": vibe_playlists, "spaceStops": space_stops},
            f,
            indent=2,
            ensure_ascii=False,
        )

    # Copy 5 Clues puzzles cleanly into ffd-hub/public/data/five-clues.json
    with open(os.path.join(HUB_DATA, "five-clues.json"), "w", encoding="utf-8") as f:
        json.dump(puzzles, f, ensure_ascii=False)

    # Build two-truths.json (36 curated Fact-or-Fiction sets tied to real episodes!)
    # Each set has 3 cards: 2 TRUE fun facts from real episodes + 1 plausible LIE (Fiction) tied to a real episode.
    curated_sets_raw = [
        (
            "Time, Ships & Stripes",
            [
                ("Clocks", "America's very first mechanical alarm clock (built in 1787) could only ever ring at 4:00 a.m.", False, "TRUTH! Clockmaker Levi Hutchins built it with a single fixed pin set to his exact wake-up time of 4:00 a.m."),
                ("Mayflower", "Mayflower passengers repaired a cracked wooden ship beam mid-Atlantic using a giant Dutch iron jackscrew.", False, "TRUTH! Without that giant iron screw passengers happened to bring from Holland, the ship would have turned back."),
                ("Zebras", "Zebras evolved black-and-white stripes mainly so lions can't spot them hiding in tall golden grass.", True, "LIE! Lions can't even see stripes clearly from 164 feet away—stripes actually scramble the flight vision of biting horseflies!"),
            ],
        ),
        (
            "Body Speed & Secret Seeds",
            [
                ("Your Nervous System", "Insulated nerve signals in your body can zip along at speeds up to 268 miles per hour.", False, "TRUTH! Myelin-insulated alpha motor neurons fire electrical impulses faster than a Formula 1 car."),
                ("Svalbard Global Seed Vault", "The Svalbard Global Seed Vault is built deep inside Arctic permafrost so seeds stay frozen even if the power fails.", False, "TRUTH! Perched on a remote Norwegian island, the permafrost acts as a natural backup freezer."),
                ("Blood Cells", "Every red blood cell in your body has a giant nucleus that takes up half the cell so it can divide rapidly.", True, "LIE! Mature human red blood cells actually eject their nucleus to maximize room for oxygen-carrying hemoglobin!"),
            ],
        ),
        (
            "Toast, Squid & Horses",
            [
                ("Toast", "Ancient Romans invented toast partly as a clever way to preserve stale bread and mask slightly off flavors.", False, "TRUTH! The English word 'toast' even comes from the Latin 'tostum,' meaning to scorch or burn."),
                ("Squid", "Squid have three hearts—two to pump blood through their gills and one to pump it to the rest of their body.", False, "TRUTH! Just like octopuses, squid are triple-hearted cephalopods with blue copper-based blood."),
                ("Horses", "Horses cannot breathe through their noses, which is why they always gallop with their mouths wide open.", True, "LIE! It's the exact opposite—horses are obligate nasal breathers and can ONLY breathe through their noses!"),
            ],
        ),
        (
            "Glow, Taste & Avocados",
            [
                ("Bioluminescence", "Over 75% of creatures living in the deep ocean can produce their own bioluminescent light.", False, "TRUTH! Deep-sea bioluminescence is the rule rather than the exception, used for hunting, defense, and communication."),
                ("Avocados", "Avocados originally evolved their massive pits so giant prehistoric ground sloths would swallow and disperse them.", False, "TRUTH! Ancient megafauna swallowed whole avocados and dropped the intact seeds miles away."),
                ("Your Gustatory System", "Your tongue is divided into four strict flavor zones where sweet can only be tasted at the tip and bitter at the back.", True, "LIE! The famous 'tongue map' is a total myth—taste buds all over your tongue detect all five basic tastes!"),
            ],
        ),
        (
            "Pink Lakes & Ancient Wonders",
            [
                ("Lake Hillier", "Australia's Lake Hillier stays bubblegum pink year-round—even if you scoop a glass of water out of it.", False, "TRUTH! Salt-loving microalgae and halobacteria give Lake Hillier its permanent strawberry-milkshake color."),
                ("Rosetta Stone", "The Rosetta Stone was originally a dramatic royal love letter carved by Cleopatra to Mark Antony.", True, "LIE! It was actually a bureaucratic tax-exemption decree honoring King Ptolemy V, written in three scripts!"),
                ("Komodo Dragons", "Komodo dragons can reproduce without a mate through a rare process called parthenogenesis.", False, "TRUTH! Female Komodo dragons have produced healthy clutches of eggs with zero male involvement."),
            ],
        ),
        (
            "Space, Oranges & Alcatraz",
            [
                ("Apollo 13", "NASA engineers saved the Apollo 13 astronauts by figuring out how to fit a square air filter into a round hole using duct tape and cardboard.", False, "TRUTH! Using only items onboard, Mission Control invented a makeshift 'mailbox' CO2 scrubber."),
                ("Oranges", "The color orange was named after the fruit—before oranges reached Europe, English speakers called the color 'yellow-red.'", False, "TRUTH! Before the 1500s, English literally used 'geoluread' (yellow-red) for the color orange!"),
                ("Alcatraz", "Alcatraz prison kept its showers freezing cold to toughen up inmates and discourage escape plots.", True, "LIE! Alcatraz deliberately served HOT showers so inmates wouldn't acclimatize to the icy San Francisco Bay water!"),
            ],
        ),
        (
            "Carrots, Pizza & Duct Tape",
            [
                ("Carrots", "Wild carrots were originally purple and yellow before Dutch growers popularized bright orange carrots.", False, "TRUTH! Purple, white, and yellow carrots came centuries before the sweet orange variety we know today."),
                ("Duct Tape", "Duct tape was originally created during World War II to seal military ammunition cases against water.", False, "TRUTH! Factory worker Vesta Stoudt wrote directly to FDR proposing waterproof cloth tape for ammo boxes!"),
                ("Pizza", "Modern tomato-sauce pizza was invented in Chicago in 1898 by an Italian baker who ran out of bread pans.", True, "LIE! Tomato-topped pizza originated in Naples, Italy in the 1700s–1800s as an affordable street food for workers!"),
            ],
        ),
        (
            "Art Heists & Giant Crabs",
            [
                ("Theft of the Mona Lisa", "The Mona Lisa became the most famous painting on Earth largely AFTER it was stolen from the Louvre in 1911.", False, "TRUTH! Before the 1911 heist made global headlines, it wasn't even the most visited painting in the Louvre."),
                ("Japanese Spider Crab", "The Japanese spider crab can grow a leg span wider than a compact car—up to 12 feet from claw to claw.", False, "TRUTH! It has the largest leg span of any arthropod on Earth."),
                ("Sistine Chapel", "Michelangelo painted the entire Sistine Chapel ceiling lying flat on his back on a padded hammock.", True, "LIE! He actually stood upright on wooden scaffolding with his neck craned back—and wrote a hilarious poem complaining about paint dripping in his face!"),
            ],
        ),
        (
            "Kiwis, Chalk & Cotton Candy",
            [
                ("Cotton Candy", "Cotton candy was co-invented by a dentist who teamed up with a candy maker to spin melted sugar.", False, "TRUTH! Nashville dentist William Morrison and confectioner John C. Wharton debuted 'Fairy Floss' in 1904!"),
                ("Kiwi (Birds)", "New Zealand's kiwi bird lays one of the largest eggs relative to body size of any bird on Earth.", False, "TRUTH! A kiwi egg can take up roughly 20% of the mother's entire body weight."),
                ("Kiwifruit", "Kiwifruit is native to New Zealand, where Maori farmers cultivated it for thousands of years.", True, "LIE! Kiwifruit is actually native to China (originally called Chinese gooseberry) and was renamed in New Zealand in 1959!"),
            ],
        ),
        (
            "Sharks, Coffee & Toothbrushes",
            [
                ("Whale Sharks", "The whale shark is the biggest fish in the ocean, yet it eats mostly microscopic plankton and tiny fish.", False, "TRUTH! These gentle filter-feeding giants can grow over 40 feet long."),
                ("Toothbrushes", "Early bristle toothbrushes in 15th-century China were made using stiff hairs from the backs of hogs' necks.", False, "TRUTH! Hog bristles mounted in bamboo or bone handles were the standard until nylon arrived in 1938!"),
                ("Coffee", "Dark roast coffee packs nearly twice as much caffeine per scoop as light roast coffee.", True, "LIE! Roasting actually breaks down caffeine slightly—light and dark roasts have nearly identical caffeine, with light often edging ahead!"),
            ],
        ),
        (
            "Islands, Owls & Crows",
            [
                ("Surtsey Island", "Surtsey Island off Iceland didn't exist until 1963, when an underwater volcano erupted and built a brand-new island.", False, "TRUTH! Scientists treat it as a strict natural laboratory to watch how life colonizes bare volcanic rock."),
                ("Crows", "Crows can recognize individual human faces, remember who wronged them, and even teach their flock to avoid that person.", False, "TRUTH! Studies show crows hold grudges for years and pass warnings to other crows."),
                ("Owls", "Owls can spin their heads in a full 360-degree circle thanks to a rubbery spiral spine.", True, "LIE! Owls can turn their heads an astonishing 270 degrees—not a full 360—using extra neck vertebrae and backup blood vessels!"),
            ],
        ),
        (
            "Peanut Butter, Pistachios & Bubbles",
            [
                ("Pistachios", "Large shipments of pistachios can spontaneously catch fire if stored improperly because of their high oil content.", False, "TRUTH! Under warm, damp conditions, self-heating oil reactions make bulk pistachios a real shipping fire hazard!"),
                ("Peanut Butter", "George Washington Carver invented modern creamy peanut butter in 1895 while working at Tuskegee Institute.", True, "LIE! Carver popularized hundreds of peanut uses, but Marcellus Gilmore Edson and John Harvey Kellogg patented peanut paste/butter earlier!"),
                ("Emperor Norton", "In 1859, a San Francisco resident declared himself 'Emperor of the United States,' and local restaurants and banks actually honored his self-printed currency.", False, "TRUTH! Joshua Norton became a beloved San Francisco folk icon whose funeral drew over 10,000 mourners."),
            ],
        ),
        (
            "Food Origins: Donuts, Sushi & Tacos",
            [
                ("Sushi", "Sushi originally began as a way to preserve fish in fermented rice—and people actually threw the rice away before eating the fish!", False, "TRUTH! Early narezushi used salty fermented rice purely as a preservative."),
                ("Potato Chips", "Potato chips became famous partly through a legend of a chef slicing potatoes paper-thin to spite a picky diner who sent his fries back.", False, "TRUTH! Chef George Crum at Moon's Lake House in Saratoga Springs helped cement crispy 'Saratoga chips' in American lore."),
                ("Donuts", "The hole in the middle of a donut was invented by police officers so they could stack donuts on their nightsticks.", True, "LIE! Ship captain Hanson Gregory claimed he punched out the raw, doughy center of fried cakes in 1847 so they would cook evenly!"),
            ],
        ),
        (
            "Space, Diamonds & Fire",
            [
                ("Diamonds", "Scientists believe it may literally rain microscopic diamonds deep inside the atmospheres of Neptune and Uranus.", False, "TRUTH! Extreme pressure and heat inside ice giants can crush carbon atoms into diamond rain."),
                ("Dark Matter", "Ordinary matter—every star, planet, and person—makes up less than 5% of the entire universe.", False, "TRUTH! Dark matter and dark energy account for roughly 95% of the cosmos."),
                ("The Sun", "The Sun is actually a giant ball of burning coal and liquid fire fueled by oxygen in space.", True, "LIE! Space has no oxygen for fire—the Sun shines via nuclear fusion, smashing hydrogen atoms into helium!"),
            ],
        ),
        (
            "Pandas, Octopuses & Platypuses",
            [
                ("Platypuses", "Platypuses glow blue-green under ultraviolet light AND males have venomous spurs on their hind legs.", False, "TRUTH! As if laying eggs and having a duck bill weren't wild enough, platypuses are biofluorescent and venomous!"),
                ("Octopuses", "Octopuses have nine brains—one central brain plus a mini-brain inside each of their eight arms.", False, "TRUTH! Roughly two-thirds of an octopus's neurons live in its arms, letting each arm taste and explore independently."),
                ("Pandas", "Giant pandas hibernate for four months every winter inside hollowed-out bamboo caves.", True, "LIE! Because bamboo is so low in calories, pandas can't build enough fat to hibernate—they just move down to warmer valleys in winter!"),
            ],
        ),
        (
            "Paper Clips, Showers & Glitter",
            [
                ("Paper Clips", "During World War II, Norwegians wore paper clips on their lapels as a silent symbol of resistance and unity.", False, "TRUTH! The paper clip meant 'we are bound together' during the Nazi occupation of Norway."),
                ("Glitter", "One of the biggest mystery buyers of glitter in the world is rumored to be the boat-making and industrial coatings industry.", False, "TRUTH! Marine gel-coats, car paints, and industrial finishes consume massive tons of specialized glitter."),
                ("Microwaves", "The microwave oven was invented on purpose by a chef trying to melt chocolate evenly without burning it.", True, "LIE! Engineer Percy Spencer discovered it by accident in 1945 when radar waves melted a chocolate bar right inside his pocket!"),
            ],
        ),
        (
            "Castles, Pompeii & Stonehenge",
            [
                ("Pompeii", "Archaeologists in Pompeii have uncovered intact fast-food street counters called thermopolia with painted menus still visible.", False, "TRUTH! Ancient Romans grabbed hot stews and spiced wine on the go from colorful sidewalk counters!"),
                ("Stonehenge", "Some of Stonehenge's massive bluestones were hauled over 140 miles from hills in Wales.", False, "TRUTH! Neolithic builders transported multi-ton stones all the way from the Preseli Hills."),
                ("Neuschwanstein Castle", "Neuschwanstein Castle was built in the 1200s as a medieval fortress to defend Bavaria from Viking raids.", True, "LIE! King Ludwig II started building it in 1869 as a fairy-tale tribute to composer Richard Wagner—it even had indoor plumbing and a telephone!"),
            ],
        ),
        (
            "Tardigrades, Wombats & Honey Bees",
            [
                ("Wombats", "Wombats are the only known animals on Earth that produce cube-shaped poop.", False, "TRUTH! Special elasticity in their intestines shapes square pellets that don't roll off rocks when marking territory!"),
                ("Tardigrades", "Microscopic tardigrades ('water bears') have survived direct exposure to the vacuum and radiation of outer space.", False, "TRUTH! By entering a dry 'tun' state, tardigrades endure boiling heat, freezing cold, and space vacuum."),
                ("Honey Bees", "Worker honey bees live for about five years, while the queen bee only lives for a single summer.", True, "LIE! It's flipped—summer worker bees live only ~6 weeks, while a queen bee can live 3 to 5 years!"),
            ],
        ),
        (
            "Music Legends: Liszt, Beatles & Piano",
            [
                ("Franz Liszt", "19th-century pianist Franz Liszt sparked 'Lisztomania,' with fans fighting over his broken piano strings and discarded gloves.", False, "TRUTH! Liszt was rock-and-roll's original heartthrob a full century before Elvis and The Beatles!"),
                ("The Piano", "The piano's full original Italian name, 'pianoforte,' literally translates to 'soft-loud.'", False, "TRUTH! Unlike harpsichords, Cristofori's invention let musicians play softly or loudly depending on key pressure."),
                ("The Beatles", "Every member of The Beatles graduated from the Royal Academy of Music in London before forming the band.", True, "LIE! None of The Beatles could even read standard sheet music fluently—they learned by ear and sheer genius!"),
            ],
        ),
        (
            "Everyday Surprises: Pencils, LEGO & Toilets",
            [
                ("LEGO", "The LEGO Group is actually the largest tire manufacturer in the world by sheer number of tires produced each year.", False, "TRUTH! LEGO molds hundreds of millions of tiny rubber tires annually—far more than Goodyear or Michelin!"),
                ("Pencils", "Standard wooden pencils have never actually contained toxic lead—the core has always been graphite mixed with clay.", False, "TRUTH! People mistook dark graphite deposits in 1500s England for a form of lead ore, and the name stuck!"),
                ("Erasers", "Before rubber erasers were invented, writers erased pencil marks by rubbing them with dried banana peels.", True, "LIE! Before rubber was discovered in 1770, people actually rolled up moistened white breadcrumbs to lift graphite off paper!"),
            ],
        ),
        (
            "World Landmarks: Eiffel, Taj & Great Wall",
            [
                ("Eiffel Tower", "The Eiffel Tower grows up to six inches taller during hot summer days because of thermal expansion of its iron.", False, "TRUTH! Heat makes the puddle-iron lattice expand, and the sun-facing side even leans slightly away!"),
                ("The Great Wall of China", "The Great Wall of China is the only human-made structure easily visible to the naked eye from the Moon.", True, "LIE! Astronauts have confirmed you cannot see the Great Wall with the naked eye from the Moon—or even easily from low Earth orbit!"),
                ("Sydney Opera House", "The Sydney Opera House's iconic white sails are covered in more than one million self-cleaning Swedish ceramic tiles.", False, "TRUTH! Glossy and matte chevron tiles shed rainwater so the shells stay bright in the harbor sun."),
            ],
        ),
        (
            "Sweet & Savory: Chocolate, Bananas & Ketchup",
            [
                ("Ketchup", "In the 1830s, tomato ketchup was briefly sold as a miracle medicine pill claimed to cure indigestion and diarrhea.", False, "TRUTH! Dr. John Cook Bennett promoted 'tomato extract' ketchup pills before it became a burger staple!"),
                ("Bananas", "Botanically speaking, a banana is officially classified as a berry—while a strawberry is NOT a berry.", False, "TRUTH! True berries develop from a single flower ovary with seeds inside—making bananas, kiwis, and watermelons berries!"),
                ("Chocolate", "White chocolate gets its creamy color from bleached cocoa beans soaked in mountain spring water.", True, "LIE! White chocolate contains cocoa butter (the fat from the bean) mixed with milk and sugar—no cocoa solids at all!"),
            ],
        ),
        (
            "Your Body: Eyes, Sleep & Brain",
            [
                ("The Human Brain", "Your brain contains no pain receptors of its own, which is why surgeons can sometimes perform brain surgery while a patient is awake.", False, "TRUTH! Headaches come from surrounding tissues, blood vessels, and nerves—not the brain tissue itself."),
                ("Your Bones", "Babies are born with roughly 270 to 300 bones—nearly 100 more than an adult—which later fuse together as they grow.", False, "TRUTH! Flexible infant bones fuse into the 206 bones of an adult skeleton."),
                ("Sleep", "Humans only ever dream during the first 10 minutes after falling asleep, before deep sleep shuts the brain down.", True, "LIE! Vivid dreaming peaks during REM sleep cycles later in the night—and your brain is nearly as active as when awake!"),
            ],
        ),
        (
            "Ocean Wonders & Weird Creatures",
            [
                ("Axolotls", "Axolotls can regenerate not just lost limbs, but also parts of their spinal cord, heart, and even brain without scarring.", False, "TRUTH! These smiling Mexican salamanders are biological superpowers studied by regenerative medicine researchers."),
                ("Dolphins", "Dolphins sleep with one half of their brain awake and one eye open so they can keep surfacing to breathe.", False, "TRUTH! Unihemispheric sleep lets dolphins rest while still swimming and watching for predators."),
                ("Sharks", "Every single shark species will suffocate within two minutes if it stops swimming forward.", True, "LIE! While great whites need forward motion, many sharks—like nurse sharks and horn sharks—can pump water over their gills while resting on the ocean floor!"),
            ],
        ),
        (
            "Gum, Arctic Foxes & Holiday Movies",
            [
                ("Fun Facts About Gum", "If you accidentally swallow chewing gum, it sticks to your stomach lining and takes about seven years to digest.", True, "LIE! Although your body can't digest the rubbery gum base, your digestive muscles move it right through your system in just a few days!"),
                ("Arctic Foxes", "Weighing just 7 to 11 pounds, Arctic foxes do not even begin to shiver until temperatures plunge below -40 degrees Fahrenheit.", False, "TRUTH! Researchers in the 1950s even saw an Arctic fox sit in -112°F air for a full hour without its core body temperature dropping!"),
                ("Fun Facts About Elf", "Will Ferrell really ate the maple-syrup spaghetti topped with candy while filming 'Elf'—giving him headaches and trouble sleeping.", False, "TRUTH! While the cotton balls were swapped for undyed cotton candy, the candy-topped maple-syrup spaghetti was 100% real!"),
            ],
        ),
        (
            "Vikings, Narwhals & Andy Warhol",
            [
                ("Vikings", "Viking warriors wore heavy horned iron helmets into battle to intimidate coastal villages across Europe.", True, "LIE! Real Vikings wore practical rounded iron caps—horned helmets were invented in 1876 by costume designer Carl Emil Doepler for a Wagner opera!"),
                ("Narwhals", "A narwhal's 10-foot spiraling horn is actually an overgrown upper left canine tooth packed with millions of sensory nerves.", False, "TRUTH! Narwhals have no chewing teeth inside their mouths, and their spiraling canine tusk senses water temperature, pressure, and salinity!"),
                ("Andy Warhol", "When archivists opened Andy Warhol's 610 cardboard Time Capsules, they found a wrapped, mummified ancient Egyptian human foot inside.", False, "TRUTH! Alongside everyday mail and receipts, Warhol had tucked away a mummified foot likely bought at a New York flea market!"),
            ],
        ),
        (
            "Trains, Greek Myths & Raccoons",
            [
                ("Fun Facts About Trains", "Standard 4-foot-8.5-inch railroad tracks were copied directly from the wheel spacing of ancient Roman war chariots.", True, "LIE! That's a famous internet myth—English pioneer George Stephenson actually based the gauge on northern English coal mine wagonways in 1830!"),
                ("Greek Mythology", "In the original ancient Greek myth, Pandora opened a giant ceramic storage jar (a pithos)—not a box.", False, "TRUTH! Dutch scholar Erasmus of Rotterdam mistranslated 'pithos' into the Latin word for box in 1508, and 'Pandora's box' stuck forever!"),
                ("Fun Facts About Jimothy", "A viral Seattle raccoon named Jimothy inspired matching donations that raised more than $250,000 for the Ballard Food Bank.", False, "TRUTH! After a painting of Jimothy sold for over $6,500, community matching gifts surged past a quarter of a million dollars!"),
            ],
        ),
        (
            "Ice, JELL-O & Hippos",
            [
                ("Fiona the Hippo", "Even though hippos spend up to 16 hours a day in rivers and pools, they cannot actually swim or float.", False, "TRUTH! Their super-dense bones pull them straight to the bottom so they bound off the riverbed in bouncy underwater leaps!"),
                ("Fun Facts About JELL-O", "JELL-O was once sold in savory 1964 salad flavors including celery, seasoned tomato, and mixed vegetable.", False, "TRUTH! And it even tinted the color-changing horses in 1939's 'The Wizard of Oz' before becoming Utah's official state snack!"),
                ("Fun Facts About Ice", "Ice skates glide smoothly only because the sharp blade melts the ice purely through extreme downward pressure.", True, "LIE! Pressure alone isn't enough—ice naturally carries a microscopic disordered liquid-like surface layer that works alongside friction!"),
            ],
        ),
        (
            "Science Myths & Human History",
            [
                ("Menstruation", "Women who live together automatically synchronize their menstrual cycles through airborne pheromones.", True, "LIE! Large modern studies have debunked the 'McClintock effect'—overlapping cycles come down to natural cycle variations and confirmation bias!"),
                ("Human Rights Day", "The 1948 Universal Declaration of Human Rights holds the Guinness World Record as the most translated document on Earth (578 languages).", False, "TRUTH! And Article 24 even recognizes rest, leisure, and paid vacation as basic human rights!"),
                ("Wampanoag People", "The very first Bible ever printed in North America (1663) was published in the Wôpanâak language—over a century before an English Bible.", False, "TRUTH! Printed in Cambridge, Massachusetts, that 1663 Bible even helped the Wampanoag Nation revive fluent native speakers starting in 1993!"),
            ],
        ),
        (
            "Cool Science, Rapa Nui & Stuffing",
            [
                ("Fun Facts About Jimothy", "Raccoons dunk their food in water because they are obsessive about washing away dirt and germs before eating.", True, "LIE! Known as 'dousing,' wetting their ultra-sensitive paws softens the skin and amplifies their sense of touch so they can inspect snacks!"),
                ("Rapa Nui/Easter Island", "Astronauts passing overhead on the International Space Station are sometimes closer to Easter Island than any other humans on Earth.", False, "TRUTH! Rapa Nui sits over 1,200 miles from its nearest inhabited neighbor—making ISS astronauts ~250 miles up closer!"),
                ("Fun Facts About Stuffing", "An 1807 French cookbook featured a wild stuffing recipe that packed 17 different birds inside one another.", False, "TRUTH! That extravagant banquet dish directly foreshadowed the modern Thanksgiving turducken!"),
            ],
        ),
    ]

    two_truths = []
    for s_idx, (set_title, items) in enumerate(curated_sets_raw):
        cards = []
        for c_idx, (ep_match, statement, is_lie, reveal) in enumerate(items):
            ep = find_ep(ep_match)
            if not ep:
                continue
            cards.append({
                "id": f"tt-{s_idx+1}-{c_idx+1}",
                "guid": ep["guid"],
                "episodeTitle": ep["title"],
                "artworkUrl": ep["artworkUrl"],
                "audioUrl": ep["audioUrl"],
                "appleUrl": ep["appleUrl"],
                "durationSec": ep["durationSec"],
                "cueSeconds": ep["cueSeconds"],
                "category": ep["primaryCategory"],
                "statement": statement,
                "isLie": is_lie,
                "revealNote": reveal,
            })
        if len(cards) == 3:
            two_truths.append({
                "id": f"set-{s_idx+1}",
                "title": set_title,
                "cards": cards,
            })

    with open(os.path.join(HUB_DATA, "two-truths.json"), "w", encoding="utf-8") as f:
        json.dump(two_truths, f, indent=2, ensure_ascii=False)

    # Build news-you-can-use.json (48 practical, genuinely useful episode tips!)
    tips_raw = [
        ("Avocados", "Ripen rock-hard avocados in a day by placing them in a paper bag with a banana or apple—both release ethylene gas that speeds up ripening naturally.", ["cooking", "kitchen", "fruit", "ripen", "food"]),
        ("Sleep", "Keep your bedroom cool (around 65°F / 18°C) and dim bright screens 45 minutes before bed so your brain's melatonin signal kicks in smoothly.", ["sleep", "health", "night", "rest", "brain"]),
        ("Coffee", "Wait 60–90 minutes after waking up for your first cup of coffee so your body's natural morning cortisol peak works first—giving you smoother energy with less afternoon crash.", ["coffee", "morning", "caffeine", "energy", "drink"]),
        ("Toothbrushes", "Store your toothbrush upright in the open air—never sealed in a damp travel cap—and replace it every 3 months (or right after a cold) to keep bristles fresh and effective.", ["hygiene", "health", "bathroom", "teeth", "daily"]),
        ("Microwaves", "Shape leftovers into a donut ring with a small hollow in the center before microwaving—it heats food evenly and eliminates the dreaded 'hot edges, icy middle.'", ["kitchen", "cooking", "microwave", "leftovers", "food"]),
        ("Your Sense of Vision", "Follow the 20-20-20 rule during screen time: every 20 minutes, look at something 20 feet away for 20 seconds to relax your eye-focusing muscles.", ["eyes", "vision", "screen", "health", "work"]),
        ("Your Nervous System", "Try a 'physiological sigh'—two quick inhales through your nose followed by one long, slow exhale—to calm your autonomic nervous system in under 30 seconds.", ["stress", "breathing", "nerves", "calm", "health"]),
        ("Batteries", "Store spare alkaline batteries at cool room temperature (not in the freezer, where condensation causes corrosion) and never mix old and new batteries in the same device.", ["home", "electronics", "batteries", "storage", "lifehack"]),
        ("Email", "Use a clear action verb in your email subject line and put your single main question in the first two sentences—it dramatically boosts fast replies.", ["email", "work", "productivity", "communication", "writing"]),
        ("Duct Tape", "Wrap a few feet of duct tape flat around an old gift card or water bottle when camping or traveling—it takes zero space and fixes torn straps, leaky gear, or blisters in a pinch.", ["travel", "camping", "diy", "repair", "everyday"]),
        ("Bread", "Never store crusty bread in the refrigerator—cold temperatures actually speed up starch crystallization and make bread go stale faster. Freeze extra slices instead!", ["bread", "kitchen", "food", "storage", "baking"]),
        ("Eggs", "Test an egg's freshness in a bowl of cold water: fresh eggs sink flat on the bottom, older-but-usable eggs stand upright, and floating eggs belong in the compost.", ["eggs", "cooking", "kitchen", "food", "safety"]),
        ("Soap", "Wash your hands with plain soap and water for a full 20 seconds—soap molecules physically break apart grease and virus shells far better than a quick rinse.", ["soap", "hygiene", "health", "clean", "science"]),
        ("Dishwashers", "Skip heavy pre-rinsing before loading a modern dishwasher—built-in turbidity sensors need a bit of food residue to run the full cleaning cycle, and enzymes need grime to cling to!", ["dishwasher", "kitchen", "cleaning", "home", "water"]),
        ("Washing Machines", "Wash everyday laundry in cold water with less detergent than the cap suggests—excess soap traps odors and dirt right back into fabric fibers.", ["laundry", "home", "cleaning", "clothing", "money"]),
        ("Clocks", "When adjusting to a new time zone or Daylight Saving Time, step into bright outdoor sunlight within 30 minutes of waking up to reset your internal circadian clock faster.", ["time", "travel", "sleep", "sunlight", "morning"]),
        ("Toast", "Revive slightly stale bread by lightly misting the crust with water and toasting it—the brief steam restores a crisp outside and soft, warm center.", ["toast", "bread", "breakfast", "kitchen", "food"]),
        ("Oranges", "Roll a citrus fruit firmly on the counter under your palm for 10 seconds before slicing—it breaks internal membranes and yields noticeably more juice.", ["oranges", "fruit", "cooking", "juice", "kitchen"]),
        ("Carrots", "Pair carrots with a drizzle of olive oil or hummus—beta-carotene is fat-soluble, so a touch of healthy fat helps your body absorb far more Vitamin A.", ["carrots", "nutrition", "health", "cooking", "vegetables"]),
        ("Honey Bees", "Plant native, pesticide-free wildflowers like lavender, coneflower, or clover in even a single balcony pot—it creates a vital refueling stop for local pollinators.", ["bees", "garden", "nature", "environment", "plants"]),
        ("Gardening", "Water garden beds early in the morning rather than at night—roots soak up moisture before midday evaporation, and leaves dry fast so fungus can't take hold.", ["gardening", "plants", "home", "nature", "outdoor"]),
        ("Lightning", "Remember 'When thunder roars, go indoors'—lightning can strike 10 miles from a rain shaft, so wait 30 minutes after the last thunder rumble before heading back out.", ["weather", "safety", "outdoor", "storm", "science"]),
        ("Your Olfactory System (Sense of Smell)", "Pinch your nose closed while taking bitter medicine or tasting something unpleasant—up to 80% of perceived flavor actually comes from smell, not taste buds!", ["smell", "taste", "body", "science", "health"]),
        ("Your Auditory System", "Follow the 60/60 headphone rule: keep volume under 60% for no more than 60 minutes at a stretch to protect delicate inner-ear hair cells that never grow back.", ["ears", "hearing", "music", "headphones", "health"]),
        ("Your Skin", "Apply broad-spectrum SPF 30+ sunscreen even on overcast days—up to 80% of UV rays pass straight through cloud cover.", ["skin", "sunscreen", "health", "outdoor", "daily"]),
        ("Water", "Keep a glass of water by your bed or desk—even mild 1–2% dehydration measurably slows focus, mood, and memory before you ever feel thirsty.", ["water", "hydration", "health", "focus", "energy"]),
        ("Kindness", "Doing one small, deliberate act of kindness triggers an immediate oxytocin and serotonin boost—literally lowering stress hormones for both the giver and receiver.", ["kindness", "mental health", "happiness", "habits", "psychology"]),
        ("The Human Brain", "To remember a new name or fact, repeat it out loud and connect it to a vivid visual image within 10 seconds—active recall locks memories in far better than passive rereading.", ["brain", "memory", "learning", "study", "productivity"]),
        ("Pizza", "Reheat leftover pizza in a covered skillet over medium-low heat with a few drops of water off to the side—you get a crackling crisp crust AND gooey melted cheese.", ["pizza", "cooking", "leftovers", "kitchen", "food"]),
        ("Cheese", "Wrap specialty cheeses in parchment or wax paper inside a loosely closed bag rather than tight plastic wrap—cheese needs to breathe so it doesn't turn ammoniacal.", ["cheese", "kitchen", "food", "storage", "cooking"]),
        ("Bananas", "Wrap the stem crown of a banana bunch tightly with foil or beeswax wrap—it slows ethylene gas escaping from the stems and buys you 2–3 extra days of yellow bananas.", ["bananas", "fruit", "kitchen", "food", "storage"]),
        ("Apples", "Keep apples in the refrigerator crisper drawer rather than the fruit bowl—they stay crisp up to 10 times longer when kept cold.", ["apples", "fruit", "kitchen", "storage", "food"]),
        ("Chocolate", "Store quality chocolate in a cool, dark cupboard around 65°F instead of the fridge—refrigeration causes moisture condensation and harmless but chalky 'sugar bloom.'", ["chocolate", "dessert", "kitchen", "food", "storage"]),
        ("Peanut Butter", "Store natural, stir-required peanut butter upside down in the pantry—the separated oil floats up to the bottom of the jar, making stirring effortless when you flip it open!", ["peanut butter", "kitchen", "food", "lifehack", "pantry"]),
        ("Grilled Cheese", "Spread a whisper-thin layer of mayonnaise instead of cold butter on the outside of your bread—its higher smoke point creates an ultra-even, golden-brown crunch.", ["grilled cheese", "cooking", "sandwich", "kitchen", "food"]),
        ("Mushrooms", "Don't crowd the pan when sautéing mushrooms, and add salt only AFTER they brown—salting too early draws out water so they steam instead of caramelizing.", ["mushrooms", "cooking", "kitchen", "food", "chef"]),
        ("Pancakes", "Stop mixing pancake batter while small lumps remain and let it rest for 5 minutes—over-stirring develops tough gluten, while resting gives you tall, fluffy stacks.", ["pancakes", "breakfast", "baking", "kitchen", "food"]),
        ("Potatoes", "Drop a pinch of baking soda into boiling water before roasting potatoes—the alkaline surface breaks down starches so they roast into shatteringly crisp edges.", ["potato", "cooking", "kitchen", "food", "crispy"]),
        ("Bicycles", "Check your bike tire pressure every couple of weeks—properly inflated tires prevent pinch flats and make every hill noticeably easier to pedal.", ["bicycle", "cycling", "fitness", "maintenance", "outdoor"]),
        ("Shoes", "Rotate between two pairs of everyday shoes so the midsole foam has 24 hours to decompress and dry out—both pairs will last far longer and support your feet better.", ["shoes", "walking", "running", "comfort", "money"]),
        ("Running", "Keep about 80% of your weekly runs at an easy 'conversational' pace—building aerobic endurance gently prevents injury and makes your fast days faster.", ["running", "fitness", "exercise", "health", "sports"]),
        ("Pencils", "Save broken pencil stubs or dull tips by chilling colored pencils in the fridge for 10 minutes before sharpening—firm wax cores snap far less in the sharpener.", ["pencils", "art", "drawing", "school", "craft"]),
        ("Paper Clips", "Thread the end of a stubborn roll of packing tape onto a paper clip after each use—you'll never hunt for the invisible tape edge with your fingernails again!", ["paper clips", "office", "organization", "lifehack", "everyday"]),
        ("Dogs", "Let your dog spend extra time sniffing on walks—15 minutes of intense scent exploration tires out a dog's brain as much as an hour of straight-line jogging!", ["dogs", "pets", "animals", "walking", "care"]),
        ("Cats", "Slow-blink lazily at a cat from across the room—in feline body language, a deliberate slow blink signals safety, trust, and affection.", ["cats", "pets", "animals", "communication", "home"]),
        ("Skunks", "If a pet gets sprayed by a skunk, skip tomato juice! Wash with a fresh mix of 1 quart 3% hydrogen peroxide, ¼ cup baking soda, and 1 tsp dish soap to actually neutralize the odor molecules.", ["skunks", "pets", "dogs", "cleaning", "chemistry"]),
        ("Volcanoes", "When hiking near active geothermal or volcanic parks like Yellowstone, stay strictly on boardwalks—thin mineral crusts often hide boiling acidic water inches below.", ["travel", "national parks", "safety", "nature", "hiking"]),
        ("Maple Syrup", "Always refrigerate pure maple syrup after opening—unlike corn-syrup blends, real maple syrup has no preservatives and can grow mold at room temperature.", ["maple syrup", "breakfast", "kitchen", "storage", "food"]),
        ("Fun Facts About Gum", "Press an ice cube onto gum stuck in clothes or carpet to turn the polymers brittle enough to scrape off cleanly—or work cooking oil or creamy peanut butter into hair so gum slides right out without scissors!", ["gum", "cleaning", "laundry", "hair", "lifehack"]),
        ("Menstruation", "For menstrual cramp relief, place a heating pad or warm water bottle above 104°F on your lower abdomen—it doesn't just relax muscles, it activates TRPV1 receptors that block pain signals at a molecular level.", ["health", "cramps", "heat", "body", "science"]),
        ("Fun Facts About Ice", "Need to chill a warm drink fast? Stir a couple tablespoons of salt into a bowl of ice and water—freezing-point depression drops the bath well below 32°F and chills a can in just 2 to 5 minutes!", ["ice", "drinks", "party", "kitchen", "science"]),
        ("Narwhals", "After eating or drinking acidic foods like citrus or soda, rinse your mouth with plain water and wait 30 minutes before brushing so you don't scrub softened tooth enamel.", ["teeth", "dental", "health", "brushing", "enamel"]),
        ("Andy Warhol", "Steal Andy Warhol's 'Time Capsule' decluttering trick: drop sentimental receipts, tickets, and keepsakes into one labeled box per season, then seal and date it instead of letting clutter pile up.", ["organizing", "clutter", "home", "art", "productivity"]),
        ("Vikings", "Take a cold-weather cue from the Vikings: layer wool instead of cotton when heading into damp winter weather—wool traps insulating air and stays warm even when wet, while wet cotton drains body heat.", ["winter", "clothing", "wool", "outdoor", "travel"]),
        ("Fiona the Hippo", "To snap crisp, glare-free photos through aquarium or zoo viewing glass, switch off your camera flash and press the lens directly against the glass to block ambient reflections.", ["photography", "zoo", "travel", "camera", "animals"]),
        ("Fun Facts About JELL-O", "Want pineapple, kiwi, or papaya in JELL-O? Use canned fruit or briefly boil fresh pieces first—raw enzymes chop gelatin's collagen web apart so it will never set otherwise!", ["jello", "cooking", "dessert", "fruit", "kitchen"]),
        ("Fun Facts About Trains", "For the smoothest train ride with the least sway or motion sickness, pick a seat near the center of the car away from the wheel bogies and facing forward in the direction of travel.", ["trains", "travel", "commute", "comfort", "motion sickness"]),
        ("Rapa Nui/Easter Island", "Move heavy furniture without straining your back by 'walking' it like Easter Island statues—gently tilt and pivot one corner forward at a time using leverage and center of gravity instead of brute-force lifting.", ["moving", "home", "furniture", "physics", "diy"]),
        ("Fun Facts About Jimothy", "Share neighborhoods safely with clever urban raccoons by admiring them from a distance, securing outdoor trash cans with locking lids, and bringing pet food indoors before dusk.", ["raccoons", "wildlife", "pets", "home", "safety"]),
        ("Fun Facts About Stuffing", "For unbeatable homemade stuffing, dry half-inch bread cubes in a 250°F oven for 40 minutes instead of leaving bread out overnight—and always bake stuffing in its own dish or check that the center hits 165°F!", ["stuffing", "thanksgiving", "cooking", "baking", "food safety"]),
    ]

    news_tips = []
    for idx, (ep_match, tip, tags) in enumerate(tips_raw):
        ep = find_ep(ep_match)
        if not ep:
            # Fallback match for Potatoes -> Potato Chips
            ep = find_ep("Potato Chips") if ep_match == "Potatoes" else None
        if not ep:
            continue
        news_tips.append({
            "id": f"tip-{idx+1}",
            "guid": ep["guid"],
            "episodeTitle": ep["title"],
            "topic": ep["topic"],
            "category": ep["primaryCategory"],
            "artworkUrl": ep["artworkUrl"],
            "audioUrl": ep["audioUrl"],
            "appleUrl": ep["appleUrl"],
            "durationSec": ep["durationSec"],
            "cueSeconds": ep["cueSeconds"],
            "tip": tip,
            "keywords": list(set(tags + ep["keywords"][:6])),
        })

    with open(os.path.join(HUB_DATA, "news-you-can-use.json"), "w", encoding="utf-8") as f:
        json.dump(news_tips, f, indent=2, ensure_ascii=False)

    # Build simplified world landmass polygons (lng, lat pairs) for crisp offline 3D Canvas Globe
    world_land = {
        "polygons": [
            # North America
            [[-168,65],[-162,70],[-140,70],[-124,69],[-110,68],[-95,69],[-82,63],[-78,53],[-64,60],[-55,52],[-60,46],[-67,45],[-70,41],[-75,35],[-81,25],[-83,29],[-90,29],[-97,26],[-97,20],[-87,21],[-83,15],[-83,9],[-78,8],[-84,10],[-92,15],[-105,20],[-112,28],[-117,32],[-122,37],[-124,42],[-125,49],[-135,57],[-152,60],[-162,55],[-166,60],[-168,65]],
            # Greenland
            [[-52,60],[-42,60],[-34,68],[-20,73],[-18,81],[-38,83],[-58,81],[-70,76],[-56,70],[-52,60]],
            # Cuba & Caribbean
            [[-84,22],[-79,23],[-74,20],[-78,20],[-84,22]],
            # South America
            [[-78,9],[-72,11],[-62,10],[-50,2],[-35,-6],[-38,-14],[-42,-23],[-52,-33],[-62,-39],[-66,-46],[-68,-54],[-73,-53],[-75,-45],[-72,-35],[-71,-20],[-77,-12],[-81,-5],[-79,2],[-78,9]],
            # UK & Ireland
            [[-6,50],[-1,51],[1,53],[-2,58],[-6,58],[-5,54],[-6,50]],
            [[-10,52],[-6,52],[-6,55],[-10,54],[-10,52]],
            # Iceland
            [[-24,64],[-14,64],[-14,66],[-24,66],[-24,64]],
            # Continental Europe + Scandinavia
            [[-9,37],[-9,43],[-2,44],[-5,48],[2,51],[8,54],[10,57],[5,60],[6,63],[14,68],[25,71],[31,70],[28,65],[22,60],[29,60],[24,56],[14,54],[18,50],[24,48],[29,46],[28,41],[24,38],[22,37],[19,40],[14,45],[16,41],[12,42],[8,44],[3,43],[-1,38],[-6,36],[-9,37]],
            # Africa
            [[-17,15],[-15,21],[-10,30],[-6,36],[3,37],[11,37],[12,33],[20,32],[25,31],[32,31],[36,24],[43,12],[51,11],[48,4],[41,-2],[40,-11],[35,-20],[32,-27],[28,-33],[18,-34],[14,-23],[12,-12],[9,-4],[9,4],[2,6],[-8,5],[-15,11],[-17,15]],
            # Madagascar
            [[44,-25],[47,-25],[50,-15],[48,-12],[44,-18],[44,-25]],
            # Asia (Eurasia East + Middle East + India + SE Asia)
            [[28,41],[35,42],[41,41],[48,45],[55,50],[60,60],[68,70],[85,73],[105,76],[130,72],[155,70],[178,66],[168,60],[160,55],[152,58],[140,54],[136,44],[129,38],[126,35],[122,40],[121,31],[118,24],[110,20],[108,12],[103,2],[100,6],[98,16],[92,22],[88,22],[80,14],[77,8],[72,20],[67,25],[57,26],[50,29],[55,22],[59,22],[52,16],[44,13],[38,20],[35,28],[35,36],[28,41]],
            # Japan
            [[130,31],[134,34],[139,35],[141,40],[145,44],[141,45],[139,40],[135,36],[130,33],[130,31]],
            # Philippines
            [[120,14],[122,18],[125,13],[126,7],[122,7],[120,14]],
            # Indonesia (Sumatra, Java, Borneo, Sulawesi)
            [[95,5],[105,-5],[103,-6],[95,2],[95,5]],
            [[106,-6],[115,-8],[114,-9],[105,-7],[106,-6]],
            [[109,2],[117,5],[118,-3],[111,-3],[109,2]],
            # New Guinea
            [[131,-2],[141,-3],[150,-10],[146,-9],[136,-5],[131,-2]],
            # Australia
            [[114,-22],[122,-18],[131,-12],[136,-12],[142,-11],[146,-19],[153,-26],[151,-34],[147,-38],[140,-37],[135,-34],[126,-32],[115,-34],[113,-27],[114,-22]],
            # Tasmania
            [[145,-41],[148,-41],[147,-43],[145,-43],[145,-41]],
            # New Zealand
            [[173,-35],[178,-38],[175,-41],[172,-44],[167,-46],[169,-43],[174,-39],[173,-35]],
            # Antarctica
            [[-180,-73],[-140,-74],[-100,-72],[-62,-64],[-58,-68],[-40,-75],[-10,-71],[25,-70],[60,-68],[95,-66],[135,-67],[168,-72],[180,-74],[180,-89],[-180,-89],[-180,-73]],
        ]
    }

    with open(os.path.join(HUB_DATA, "world-land.json"), "w", encoding="utf-8") as f:
        json.dump(world_land, f)

    geo_count = sum(1 for e in episodes if e["location"])
    print(f"✓ Built episodes.json: {len(episodes)} episodes ({geo_count} globe-pinned)")
    print(f"✓ Built playlists.json: {len(instant_categories)} categories + {len(vibe_playlists)} vibes")
    print(f"✓ Built two-truths.json: {len(two_truths)} curated sets ({len(two_truths)*3} cards)")
    print(f"✓ Built news-you-can-use.json: {len(news_tips)} practical tips")
    print(f"✓ Built world-land.json: {len(world_land['polygons'])} landmass polygons")


if __name__ == "__main__":
    main()
