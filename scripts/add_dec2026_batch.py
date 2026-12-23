#!/usr/bin/env python3
"""
Prepends the 19 newly released Fun Facts Daily episodes (Nov 24 – Dec 18, 2026)
with hand-crafted trivia questions, vault bonuses, and 5-Clues puzzles into:
  - public/data/questions.json
  - five-clues/public/data/puzzles.json
"""

import json
import os
import re

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
QUESTIONS_PATH = os.path.join(ROOT, "public", "data", "questions.json")
PUZZLES_PATH = os.path.join(ROOT, "five-clues", "public", "data", "puzzles.json")
NEW_RSS_PATH = "/tmp/ffd_new_episodes.json"
DEFAULT_ART = (
    "https://megaphone.imgix.net/podcasts/fe3784ae-198b-11f0-91a3-0f6a7cb73d31/"
    "image/68ba595ba6ba941c972898366cb62e76.png?ixlib=rails-4.3.1&max-w=600&max-h=600&fit=crop&auto=format,compress"
)

def make_pattern(topic: str) -> str:
    words = topic.split()
    out_words = []
    for w in words:
        chars = []
        for idx, ch in enumerate(w):
            if not ch.isalpha():
                chars.append(ch)
            elif idx == 0 or (len(w) >= 5 and idx == len(w) // 2):
                chars.append(ch.upper())
            else:
                chars.append("_")
        out_words.append(" ".join(chars))
    return "    ".join(out_words)

CRAFTED = {
    "a1aaf0bc-fa86-11f1-9603-9b5a8e9a1c11": {
        "title_fix": "Fun Facts About Gum",
        "category": "Foods",
        "cueSeconds": 240,
        "question": "Why did Dubble Bubble inventor Walter Diemer make the first bubble gum pink in 1928?",
        "options": [
          "Pink was the only food coloring available in large enough quantity at the factory",
          "It was named after his favorite strawberry milkshake stand in Philadelphia",
          "Market research showed kids preferred pink over blue and yellow",
          "Natural chicle sap turns bright pink when boiled with sugar"
        ],
        "correctIndex": 0,
        "explanation": "When Fleer accountant Walter Diemer perfected Dubble Bubble in 1928, pink became the iconic color of bubble gum simply because it was the only food coloring on hand in large enough quantity at the factory! Chewing gum also made retail history in 1974 when a 10-pack of Wrigley's Juicy Fruit became the first item ever scanned with a UPC barcode.",
        "vaultBonus": {
          "cueSeconds": 390,
          "question": "What product made retail history on June 26, 1974 as the very first item ever scanned with a UPC barcode?",
          "options": [
            "A 10-pack of Wrigley's Juicy Fruit gum",
            "A box of Kellogg's Corn Flakes",
            "A can of Campbell's Tomato Soup",
            "A 6-pack of Coca-Cola bottles"
          ],
          "correctIndex": 0,
          "explanation": "On June 26, 1974, at a supermarket in Troy, Ohio, a 10-pack of Wrigley's Juicy Fruit became the first item ever scanned with a UPC barcode!"
        },
        "topic": "Gum",
        "aliases": ["Chewing Gum", "Bubble Gum", "Bubblegum"],
        "clues": [
          "Archaeologists in Estonia recovered DNA from a 10,500-year-old chewed lump of birch tar, revealing a Stone Age teenager who softened tree bark this way.",
          "Its modern form began by accident in 1869 when New York inventor Thomas Adams failed to turn Mexican chicle sap into a rubber substitute.",
          "In 1928, an accountant colored a stretchy version pink purely because it was the only food dye left in bulk at the factory.",
          "A 10-pack of a famous fruit-flavored variety became the very first product ever scanned with a UPC barcode in 1974.",
          "Despite a classic playground myth, swallowing it does NOT leave it stuck in your stomach for seven years!"
        ],
        "funTakeaway": "Swallowed gum passes through in a few days—and bubble gum is pink only because it was the sole dye left at the factory!"
    },
    "4f89d0a8-f9c0-11f1-adc9-97160734297f": {
        "category": "Animals",
        "cueSeconds": 180,
        "question": "At what temperature does an Arctic fox finally start to shiver?",
        "options": [
          "Right at 32°F (0°C)",
          "Around 0°F (-18°C)",
          "Below -40°F (-40°C)",
          "Only below -100°F (-73°C)"
        ],
        "correctIndex": 2,
        "explanation": "Weighing just 7 to 11 pounds, Arctic foxes don't even begin to shiver until temperatures plunge below -40°F! Researchers in the 1950s even observed one sitting comfortably in -112°F air for a full hour without its core body temperature dropping.",
        "vaultBonus": {
          "cueSeconds": 540,
          "question": "How far did a tracked young female Arctic fox walk in just 76 days from Norway's Svalbard archipelago to Canada's Ellesmere Island?",
          "options": [
            "412 miles",
            "980 miles",
            "2,178 miles",
            "4,500 miles"
          ],
          "correctIndex": 2,
          "explanation": "In a jaw-dropping endurance feat, a tracked young female Arctic fox walked 2,178 miles across sea ice and the Greenland ice sheet in just 76 days!"
        },
        "topic": "Arctic Foxes",
        "aliases": ["Arctic Fox", "White Fox", "Polar Fox"],
        "clues": [
          "Generations reuse the same permafrost dens for centuries, turning them into nutrient-rich green wildflower oases visible from space.",
          "Rather than cold air, shorter autumn daylight hours trigger most of them to swap their brown-gray coat for thick white camouflage.",
          "Weighing only 7 to 11 pounds, these hardy canines do not even begin to shiver until temperatures drop below -40 degrees.",
          "They are Iceland's sole native land mammal, and one tracked female walked 2,178 miles from Svalbard to Canada in 76 days.",
          "With a bushy scarf-like tail and fur-covered paws, they leap and dive nose-first into snow to catch lemmings."
        ],
        "funTakeaway": "Arctic foxes don't even shiver until -40°F, and their centuries-old dens create green tundra gardens visible from space!"
    },
    "df110ea0-f8f6-11f1-a34c-df8fe0a0bb16": {
        "title_fix": "Fun Facts About Menstruation",
        "category": "Science",
        "cueSeconds": 260,
        "question": "Before Sally Ride's six-day 1983 Space Shuttle flight, how many tampons did NASA engineers famously ask if she would need?",
        "options": [
          "10",
          "25",
          "100",
          "500"
        ],
        "correctIndex": 2,
        "explanation": "NASA engineers infamously asked Sally Ride if 100 tampons would be the right number for a six-day spaceflight—and missions proved periods work normally in microgravity because uterine contractions move fluid rather than gravity!",
        "vaultBonus": {
          "cueSeconds": 420,
          "question": "Roughly what percentage of mammal species on Earth actually menstruate?",
          "options": [
            "Fewer than 2 percent",
            "About 25 percent",
            "Roughly half of all mammals",
            "Nearly 90 percent"
          ],
          "correctIndex": 0,
          "explanation": "Menstruation is remarkably rare in nature—fewer than 2 percent of mammal species menstruate, including humans, primates, certain bats, the elephant shrew, and the Cairo spiny mouse."
        },
        "topic": "Menstruation",
        "aliases": ["Periods", "Menstrual Cycle", "Your Period"],
        "clues": [
          "Fewer than 2 percent of all mammal species experience this biological cycle, including primates, certain bats, and the Cairo spiny mouse.",
          "Modern disposable products for it evolved out of World War I wood-pulp surgical bandages.",
          "Scientists study how macrophages guide the uterine lining to repair itself roughly 450 times in a lifetime without leaving a single scar.",
          "In 1983, NASA engineers famously asked astronaut Sally Ride if 100 supplies would be enough for a six-day spaceflight.",
          "Large studies have debunked the 'syncing' myth, while heating pads above 104°F activate TRPV1 receptors to ease cramps."
        ],
        "funTakeaway": "Fewer than 2% of mammal species menstruate—and the uterine lining heals itself ~450 times without leaving a single scar!"
    },
    "5ce8f816-f829-11f1-923e-4b955165ae2e": {
        "category": "Science",
        "cueSeconds": 210,
        "question": "By roughly how much does water expand when it freezes into an open six-sided ice crystal lattice?",
        "options": [
          "About 1%",
          "About 9%",
          "About 25%",
          "About 40%"
        ],
        "correctIndex": 1,
        "explanation": "Unlike almost every other substance, water expands by about 9% when freezing into a six-sided crystal lattice—making ice float on lakes to insulate winter aquatic life while exerting enough force to burst pipes!",
        "vaultBonus": {
          "cueSeconds": 470,
          "question": "How did 19th-century Boston 'Ice King' Frederic Tudor keep New England pond ice frozen on ships sailing all the way to India?",
          "options": [
            "By packing the blocks in free sawmill sawdust",
            "By wrapping each block in salted whale blubber",
            "By lining ship hulls with volcanic pumice",
            "By spraying liquid nitrogen from iron tanks"
          ],
          "correctIndex": 0,
          "explanation": "Frederic Tudor insulated massive blocks of frozen New England pond water in free sawmill sawdust and shipped them thousands of miles to tropical ports and as far as Calcutta, India!"
        },
        "topic": "Ice",
        "aliases": ["Frozen Water", "Glaciers", "Ice Cubes"],
        "clues": [
          "In East Antarctica's Allan Hills, researchers have dated samples of this frozen substance to 6 million years old, trapping bubbles of prehistoric air.",
          "Under extreme pressure inside labs and icy moons, it can form over 20 crystal structures, including 'hot' plastic VII that stays solid at hundreds of degrees.",
          "It expands by about 9% as its molecules lock into an open six-sided crystal lattice, making it float instead of sink.",
          "19th-century Boston entrepreneur Frederic Tudor packed it in free sawmill sawdust and shipped it all the way to Calcutta, India.",
          "Stirring salt into a bath of water and these cubes triggers freezing-point depression, chilling a warm soda in just 2 to 5 minutes."
        ],
        "funTakeaway": "Water expands ~9% when freezing—and 19th-century 'Ice King' Frederic Tudor shipped New England pond ice in sawdust all the way to India!"
    },
    "35d6aa70-f761-11f1-bbfa-e3bf516dda63": {
        "category": "Pop Culture",
        "cueSeconds": 280,
        "question": "Why did Macy's decline to let the holiday movie 'Elf' feature Buddy working at their department store?",
        "options": [
          "They objected to an imposter Santa because of their ties to 'Miracle on 34th Street'",
          "They were remodeling their flagship New York store during filming",
          "They wanted Will Ferrell to wear red instead of a green costume",
          "They already had an exclusive movie deal with 'Home Alone'"
        ],
        "correctIndex": 0,
        "explanation": "Macy's objected to portraying a fake Santa because of their historic ties to 'Miracle on 34th Street,' so director Jon Favreau revived classic Manhattan rival Gimbels instead!",
        "vaultBonus": {
          "cueSeconds": 560,
          "question": "What did Will Ferrell actually eat in the doctor's office scene where Buddy munches on 'cotton balls'?",
          "options": [
            "Real sterile cotton dipped in vanilla",
            "Undyed cotton candy",
            "Shredded white marshmallows",
            "Whipped egg whites"
          ],
          "correctIndex": 1,
          "explanation": "The prop team swapped in undyed cotton candy for the cotton balls—though Ferrell really DID eat the maple-syrup spaghetti topped with candy!"
        },
        "topic": "Elf",
        "aliases": ["Elf Movie", "Buddy the Elf"],
        "clues": [
          "Screenwriter David Berenbaum originally wrote this 1993 script as a darker PG-13 comedy with Jim Carrey or Chris Farley in mind.",
          "Rather than early 2000s CGI, director Jon Favreau used classic forced perspective, split-scale sets, and hand-animated stop-motion puppets.",
          "Macy's turned down a starring role because of 'Miracle on 34th Street,' so filmmakers revived defunct rival Gimbels instead.",
          "Will Ferrell reportedly turned down $29 million for a sequel to protect the original holiday classic's legacy.",
          "The prop team swapped cotton balls for undyed cotton candy, though the maple-syrup-and-candy spaghetti was 100% real!"
        ],
        "funTakeaway": "Macy's turned down 'Elf' over the fake Santa—and Buddy's cotton balls were actually undyed cotton candy!"
    },
    "6bb7244e-f509-11f1-a64c-77e677779478": {
        "category": "History",
        "cueSeconds": 250,
        "question": "Which mid-century musical culture popularized the modern slang meaning of the word 'cool'?",
        "options": [
          "1950s surf rock in California",
          "Mid-century jazz culture with icons like Lester Young and Miles Davis",
          "1960s British Invasion bands in Liverpool",
          "1920s Broadway musical theater"
        ],
        "correctIndex": 1,
        "explanation": "Appearing in print in a 1933 Zora Neale Hurston story and linked to the West African Yoruba concept of 'itutu' (poise and grace), 'cool' exploded into global slang through jazz legends like Lester Young, Charlie Parker, and Miles Davis!",
        "vaultBonus": {
          "cueSeconds": 510,
          "question": "Why does peppermint make your mouth feel cold even though it doesn't lower your body temperature?",
          "options": [
            "Menthol evaporates saliva instantaneously",
            "Menthol triggers TRPM8 nerve receptors that send a cold signal to your brain",
            "Peppermint leaves absorb infrared heat from your tongue",
            "Menthol temporarily slows blood flow to taste buds"
          ],
          "correctIndex": 1,
          "explanation": "Menthol chemically tricks the TRPM8 protein receptor on sensory nerves into firing a 'cold' signal to your brain without dropping your temperature by a single degree!"
        },
        "topic": "The Word \"Cool\"",
        "aliases": ["Cool", "Word Cool", "The Word Cool"],
        "clues": [
          "Tracing back to Old English 'col' and the root 'gel-', it shares a linguistic family tree with glacier and gelato.",
          "By 1728, dictionaries recorded it paired with big sums of money—like 'a _____ million'—to state a huge number calmly.",
          "Scholars link its slang ethos of poise and composure to the West African Yoruba concept of 'itutu' and mid-century jazz legends.",
          "Art calls blue one of these colors, yet physics flips it: blue stars over 30,000 Kelvin burn far hotter than red stars.",
          "Peppermint fakes this sensation by triggering TRPM8 receptors, and this four-letter slang word has outlasted 'groovy' and 'rad.'"
        ],
        "funTakeaway": "'Cool' shares roots with 'gelato,' surged through jazz culture, and has outlasted every rival slang word from 'groovy' to 'rad'!"
    },
    "f9a47a00-f445-11f1-b641-2f5d7da3261e": {
        "category": "History",
        "cueSeconds": 220,
        "question": "What Guinness World Record is held by the 1948 Universal Declaration of Human Rights?",
        "options": [
          "The longest treaty ever ratified by the United Nations",
          "The most translated document on Earth (578 languages and dialects)",
          "The fastest international agreement ever drafted in a single day",
          "The document signed by the most monarchs in history"
        ],
        "correctIndex": 1,
        "explanation": "Chaired by Eleanor Roosevelt and revised by Indian advocate Hansa Mehta to begin 'All human beings are born free and equal,' the 1948 declaration is the most translated document on Earth—available in 578 languages and dialects!",
        "vaultBonus": {
          "cueSeconds": 380,
          "question": "Which surprisingly modern everyday benefit is explicitly recognized as a basic human right in Article 24 of the Universal Declaration of Human Rights?",
          "options": [
            "Free high-speed public libraries",
            "Rest, leisure, and paid vacation",
            "Access to a personal musical instrument",
            "Subsidized public rail travel"
          ],
          "correctIndex": 1,
          "explanation": "Article 24 explicitly recognizes rest, leisure, reasonable limits on working hours, and periodic holidays with pay as basic human rights!"
        },
        "topic": "Human Rights Day",
        "aliases": ["Human Rights", "Universal Declaration of Human Rights"],
        "clues": [
          "Indian delegate Hansa Mehta successfully revised Article 1 of its foundational 1948 Paris document from 'All men' to 'All human beings.'",
          "Its 30-article declaration holds the Guinness World Record as the most translated document on Earth, spanning 578 languages.",
          "Article 24 of its charter remarkably recognizes rest, leisure, and paid vacation as fundamental freedoms.",
          "Its open-source blue hand-and-bird emblem was chosen from over 15,000 entries across 190 countries in 2011.",
          "Observed every December 10—the same date as the Nobel Peace Prize by coincidence—honoring the UN declaration chaired by Eleanor Roosevelt."
        ],
        "funTakeaway": "The 1948 Universal Declaration of Human Rights is the most translated document on Earth (578 languages) and even includes paid vacation in Article 24!"
    },
    "441c77e2-f381-11f1-a267-93679e603a32": {
        "category": "Animals",
        "cueSeconds": 195,
        "question": "What actually IS a narwhal's famous spiraling 10-foot 'horn'?",
        "options": [
          "A hardened ridge of nasal cartilage",
          "An oversized upper left canine tooth packed with nerve endings",
          "A hollow bone used to amplify sonar clicks",
          "A fused keratin spike similar to a rhino horn"
        ],
        "correctIndex": 1,
        "explanation": "A narwhal's spiraling tusk is actually an oversized upper left canine tooth packed with millions of microscopic nerve endings that sense water temperature, pressure, and salinity—and medieval Norse traders sold them as unicorn horns for up to 10× their weight in gold!",
        "vaultBonus": {
          "cueSeconds": 480,
          "question": "What do scientists call the rare hybrid offspring of a narwhal and a beluga whale?",
          "options": [
            "A beluwhal",
            "A narluga",
            "A unicuga",
            "An arctica"
          ],
          "correctIndex": 1,
          "explanation": "Narwhals and their closest relatives, beluga whales, have occasionally interbred in Arctic waters, producing a rare hybrid called a narluga!"
        },
        "topic": "Narwhals",
        "aliases": ["Narwhal", "Unicorn of the Sea"],
        "clues": [
          "Their name comes from Old Norse words meaning 'corpse whale,' yet they live up to 90–100 years, fading from blue-gray to nearly white.",
          "They have no teeth inside their mouths for chewing and instead vacuum up squid, shrimp, and halibut as suction feeders.",
          "Norse traders sold their spiraling appendage across medieval Europe for up to ten times its weight in gold—even building Denmark's coronation chair from it.",
          "That 10-foot counterclockwise spiral is actually an overgrown upper left canine tooth packed with millions of sensory nerve endings.",
          "Known as the 'unicorns of the sea,' these deep-diving Arctic whales occasionally interbreed with belugas to produce a 'narluga.'"
        ],
        "funTakeaway": "A narwhal's 'horn' is actually a 10-foot left canine tooth packed with millions of sensory nerves—and medieval traders sold them as unicorn horns!"
    },
    "ad7aa730-f2a6-11f1-a0bb-239e5a04174f": {
        "category": "Art",
        "cueSeconds": 230,
        "question": "How did Pittsburgh-born Andrew Warhola end up dropping the final 'a' from his last name to become Andy Warhol?",
        "options": [
          "A 1949 print typo in Glamour magazine accidentally dropped the last letter",
          "A New York art dealer insisted a shorter name would fit better on posters",
          "An immigration clerk misspelled it on his university diploma",
          "He shortened it after winning a Campbell's Soup design contest"
        ],
        "correctIndex": 0,
        "explanation": "After moving to New York City, a 1949 print typo in Glamour magazine accidentally credited him as 'Andy Warhol'—and he loved the sleek new spelling so much he kept it forever!",
        "vaultBonus": {
          "cueSeconds": 540,
          "question": "What jaw-dropping object did archivists discover inside one of Andy Warhol's 610 sealed cardboard 'Time Capsules'?",
          "options": [
            "An uncashed $1 million check from Elvis Presley",
            "A wrapped, mummified human foot from ancient Egypt",
            "The original stolen frame of the Mona Lisa",
            "A gold bar hidden inside a Campbell's Soup can"
          ],
          "correctIndex": 1,
          "explanation": "Alongside daily mail, receipts, and souvenirs in his 610 cardboard Time Capsules, archivists found a wrapped, mummified ancient Egyptian foot he likely picked up at a New York flea market!"
        },
        "topic": "Andy Warhol",
        "aliases": ["Warhol", "Andrew Warhola"],
        "clues": [
          "In 1985, Commodore hired him to paint Debbie Harry live on an Amiga 1000 computer, and 28 lost floppy-disk artworks were rescued in 2014.",
          "A 1949 typo in Glamour magazine accidentally chopped the final letter off his birth surname, Warhola, and he kept it.",
          "Away from his studio, his 175 flea-market cookie jars sold at Sotheby's for $247,830, and one of his 610 Time Capsule boxes hid an ancient mummified foot.",
          "In 1962, he hand-painted 32 separate canvases—one for every flavor of Campbell's Soup on supermarket shelves.",
          "This silver-haired Pop Art icon made screen prints of Marilyn Monroe and soup cans into museum masterpieces."
        ],
        "funTakeaway": "Andy Warhol got his name from a 1949 magazine typo—and one of his 610 cardboard Time Capsules held an ancient Egyptian mummified foot!"
    },
    "7f7fc998-f1eb-11f1-b814-5345eec3d5ff": {
        "category": "History",
        "cueSeconds": 175,
        "question": "Who actually popularized the famous (but historically inaccurate) image of Vikings wearing horned helmets?",
        "options": [
          "10th-century Norwegian blacksmiths in Oslo",
          "Costume designer Carl Emil Doepler for Richard Wagner's 1876 opera cycle",
          "Hollywood silent-film directors in the 1920s",
          "Medieval English monks sketching coastal raids"
        ],
        "correctIndex": 1,
        "explanation": "Real Vikings wore practical rounded iron caps like Norway's Gjermundbu helmet—the horned-helmet myth wasn't invented until 1876 by costume designer Carl Emil Doepler for Richard Wagner's Ring opera cycle!",
        "vaultBonus": {
          "cueSeconds": 430,
          "question": "Which everyday wireless technology is named after a 10th-century Danish Viking king who united competing tribes?",
          "options": [
            "Wi-Fi",
            "Bluetooth",
            "GPS",
            "NFC"
          ],
          "correctIndex": 1,
          "explanation": "Bluetooth is named after 10th-century Danish king Harald Bluetooth, and its iconic blue symbol merges his initials from the Younger Futhark runic alphabet!"
        },
        "topic": "Vikings",
        "aliases": ["The Vikings", "Viking", "Norse"],
        "clues": [
          "Tree-ring carbon dating from a 993 CE solar storm pinpointed their woodcutting at Newfoundland's L'Anse aux Meadows to the exact year 1021 CE.",
          "Sweden's Spillings Hoard revealed over 14,200 Islamic silver dirhams, proving their trade networks stretched all the way to Baghdad.",
          "Modern Bluetooth technology is named after one of their 10th-century Danish kings, merging his runic initials into its logo.",
          "They kept up weekly hygiene—naming Saturday 'Laugardagr' (washing day)—and carried bone combs, tweezers, and bronze ear spoons.",
          "Despite pop culture, these Norse seafarers NEVER wore horned helmets; that look came from an 1876 Wagner opera costume designer."
        ],
        "funTakeaway": "Vikings never wore horned helmets (thank an 1876 opera costume designer!)—and Bluetooth is literally named after a 10th-century Viking king!"
    },
    "755b8ad6-ef86-11f1-b4cb-b712e4557c18": {
        "category": "Animals",
        "cueSeconds": 210,
        "question": "Even though hippos like Fiona spend up to 16 hours a day in the water, what surprising thing can hippos NOT actually do?",
        "options": [
          "Hold their breath for more than 30 seconds",
          "Swim or float",
          "Close their nostrils underwater",
          "Open their eyes beneath the surface"
        ],
        "correctIndex": 1,
        "explanation": "Because of their ultra-dense bones and heavy muscles, hippos cannot actually swim or float—instead, they sink straight to the bottom and push off the river floor in slow, bouncy underwater leaps!",
        "vaultBonus": {
          "cueSeconds": 410,
          "question": "How much did Cincinnati Zoo celebrity Fiona the hippo weigh when she was born six weeks prematurely in 2017?",
          "options": [
            "Just 29 pounds",
            "62 pounds",
            "95 pounds",
            "140 pounds"
          ],
          "correctIndex": 0,
          "explanation": "Born six weeks early at just 29 pounds (compared to 55–120 pounds for a full-term calf), Fiona became the smallest Nile hippopotamus ever to survive, aided by pediatric nurses from Cincinnati Children's Hospital!"
        },
        "topic": "Fiona the Hippo",
        "aliases": ["Fiona", "Hippo Fiona"],
        "clues": [
          "Vascular access nurses from Cincinnati Children's Hospital stepped in with portable ultrasounds and tiny pediatric catheters to place an IV through her thick hide.",
          "Weighing just 29 pounds when born six weeks prematurely in January 2017, she became the smallest Nile hippopotamus ever to survive.",
          "In October 2017, she went viral globally after photobombing a wedding proposal right behind her underwater viewing window.",
          "Her species cannot actually swim or float—they sink like diving weights and bound off the bottom—and they secrete oily reddish natural sunscreen.",
          "This beloved Cincinnati Zoo superstar inspired children's books, an ice cream flavor, and became a big sister to baby Fritz in 2022."
        ],
        "funTakeaway": "Fiona survived being born at just 29 pounds—and despite living in water 16 hours a day, hippos can't actually swim or float!"
    },
    "bdb07d72-eeba-11f1-b1ac-6f972c43d5bf": {
        "category": "Foods",
        "cueSeconds": 240,
        "question": "Why do fresh pineapple, kiwi, and papaya prevent JELL-O from ever setting properly?",
        "options": [
          "Their citric acid boils away the water",
          "They contain protein-digesting enzymes that chop gelatin's collagen web into fragments",
          "Their natural sugars block refrigeration from cooling the bowl",
          "They float to the top and trap air bubbles"
        ],
        "correctIndex": 1,
        "explanation": "Raw pineapple, kiwi, and papaya contain protein-digesting enzymes that literally snip JELL-O's delicate collagen web to pieces—so using canned fruit or briefly heating fresh fruit deactivates those enzymes!",
        "vaultBonus": {
          "cueSeconds": 160,
          "question": "How much did carpenter Pearl Wait sell the JELL-O formula and trademark for in 1899 before sales skyrocketed to nearly $1 million by 1906?",
          "options": [
            "$50",
            "$450",
            "$15,000",
            "$100,000"
          ],
          "correctIndex": 1,
          "explanation": "Wait sold the JELL-O formula and trademark (named by his wife May) to his neighbor Orator Francis Woodward for just $450 in 1899!"
        },
        "topic": "JELL-O",
        "aliases": ["Jello", "Jell-O", "Gelatin"],
        "clues": [
          "The first U.S. patent for a powdered version went in 1845 to Peter Cooper, the builder of America's first steam locomotive.",
          "Carpenter Pearl Wait's wife May named it in 1897, before he sold the whole formula and trademark to his neighbor for $450 in 1899.",
          "It tinted the color-changing horses in 1939's 'The Wizard of Oz,' debuted savory celery and tomato flavors in 1964, and became Utah's official state snack in 2001.",
          "A finished bowl is 85% water trapped in under 2% collagen protein that melts right below human body temperature at 90–95°F.",
          "Fresh pineapple, kiwi, and papaya enzymes chop its protein web apart so this wobbly dessert won't set unless the fruit is canned or heated!"
        ],
        "funTakeaway": "JELL-O sold for just $450 in 1899, tinted the horses in 'The Wizard of Oz,' and melts right below body temperature!"
    },
    "940b54be-edfd-11f1-a148-53027a699e14": {
        "category": "Science",
        "cueSeconds": 300,
        "question": "Which three wild animals inspired Japanese engineers to redesign the 500 Series Shinkansen bullet train to be faster and quieter?",
        "options": [
          "Cheetah, shark, and peregrine falcon",
          "Kingfisher, owl, and Adélie penguin",
          "Dolphin, bat, and albatross",
          "Sailfish, dragonfly, and snow leopard"
        ],
        "correctIndex": 1,
        "explanation": "Engineers modeled the Shinkansen's nose on a kingfisher's beak to eliminate tunnel sonic booms, added owl-feather serrations to quiet the overhead pantograph, and shaped its support strut like an Adélie penguin to slash wind drag!",
        "vaultBonus": {
          "cueSeconds": 190,
          "question": "What event on November 18, 1883 became known as the 'Day of Two Noons' thanks to North American railroads?",
          "options": [
            "The first solar eclipse watched from a steam locomotive",
            "The introduction of standardized modern time zones by railroads",
            "The completion of the first double-decker transcontinental bridge",
            "The opening of London's underground steam subway"
          ],
          "correctIndex": 1,
          "explanation": "North American railroads created modern standardized time zones on November 18, 1883—35 years before Congress wrote them into federal law in 1918!"
        },
        "topic": "Trains",
        "aliases": ["Train", "Railroads", "Railways", "Bullet Trains"],
        "clues": [
          "Despite a viral myth, their standard 4-foot-8.5-inch track gauge did NOT come from Roman war chariots—George Stephenson set it from English coal mine wagonways in 1830.",
          "Electric versions pull power from overhead wires using a pantograph, a hinged arm originally invented in 1603 as a drawing tool for artists.",
          "Their wheels are subtly cone-shaped rather than flat cylinders so solid steel axles can glide smoothly around curves.",
          "North American operators invented modern time zones on 1883's 'Day of Two Noons,' decades before Congress passed a law.",
          "Japan's 500 Series Shinkansen borrowed a kingfisher beak, owl-feather serrations, and a penguin strut to race quietly down the tracks."
        ],
        "funTakeaway": "Railroads invented modern time zones in 1883, and Japan's bullet train borrowed biomimicry from kingfishers, owls, and penguins!"
    },
    "9b592d82-ed34-11f1-9a27-cb5ef2b68cc1": {
        "category": "History",
        "cueSeconds": 270,
        "question": "In the original ancient Greek myth, what container did Pandora actually open before a 1508 Latin translation turned it into a 'box'?",
        "options": [
          "A woven reed basket",
          "A large ceramic storage jar called a pithos",
          "A carved bronze treasure chest",
          "A sealed ivory amphora"
        ],
        "correctIndex": 1,
        "explanation": "Ancient Greek accounts actually described Pandora opening a giant ceramic storage jar called a pithos—until Dutch scholar Erasmus accidentally translated it into the Latin word for 'box' in 1508!",
        "vaultBonus": {
          "cueSeconds": 430,
          "question": "Which Greek god's winged, two-snake staff (the caduceus) is frequently mixed up on American medical logos with the true single-snake Rod of Asclepius?",
          "options": [
            "Apollo",
            "Hermes (god of trade, travel, and diplomacy)",
            "Poseidon",
            "Hephaestus"
          ],
          "correctIndex": 1,
          "explanation": "The true medical emblem is the single-snake Rod of Asclepius—Hermes's winged, two-snake caduceus got mixed into medicine after an 1844 publisher's mark and a 1902 U.S. Army Medical Corps uniform decision!"
        },
        "topic": "Greek Mythology",
        "aliases": ["Greek Myths", "Ancient Greek Mythology"],
        "clues": [
          "Because ancient city-states adapted deities locally, Spartans actually worshipped Aphrodite, goddess of love, armed with a spear and shield.",
          "In Homer's Iliad, twin giants overpowered Ares, the god of war, and stuffed him inside a bronze jar for 13 months.",
          "A 1508 translation swap by Erasmus turned Pandora's ceramic storage jar ('pithos') into the famous 'box' we quote today.",
          "It gave modern anatomy the Achilles tendon, the atlas vertebra, and the iris of your eye—plus everyday words like 'mentor' and 'phobia.'",
          "Even the U.S. Army mixed up Hermes's two-snake staff with Asclepius's single-snake rod from these ancient tales of Mount Olympus."
        ],
        "funTakeaway": "Pandora's 'box' was actually a giant ceramic jar (mistranslated in 1508), and Spartans worshipped Aphrodite as an armored warrior!"
    },
    "5ea1182a-ec60-11f1-bdea-4faf27402df4": {
        "category": "Geography",
        "cueSeconds": 310,
        "question": "What life-saving FDA-approved medication used to prevent organ transplant rejection was discovered in soil samples from Rapa Nui (Easter Island)?",
        "options": [
          "Penicillin",
          "Rapamycin",
          "Quinine",
          "Paclitaxel"
        ],
        "correctIndex": 1,
        "explanation": "From 1964 Rapa Nui soil samples, scientist Suren Sehgal isolated rapamycin—even hiding the bacteria cultures in his home freezer when his lab closed in 1982—saving countless organ-transplant patients worldwide!",
        "vaultBonus": {
          "cueSeconds": 180,
          "question": "Because Rapa Nui is over 1,200 miles from its nearest inhabited neighbor, who are sometimes the closest humans on Earth to the island?",
          "options": [
            "Astronauts passing overhead on the International Space Station",
            "Researchers at McMurdo Station in Antarctica",
            "Cruise passengers docked in Tahiti",
            "Sailors passing through the Panama Canal"
          ],
          "correctIndex": 0,
          "explanation": "At just ~250 miles above Earth, astronauts orbiting aboard the International Space Station are frequently closer to Rapa Nui than any other humans on the planet!"
        },
        "topic": "Rapa Nui / Easter Island",
        "aliases": ["Rapa Nui", "Easter Island"],
        "clues": [
          "Because it sits over 1,200 miles from its nearest inhabited neighbor, astronauts aboard the ISS are sometimes the closest humans to it.",
          "Soil collected here in 1964 yielded rapamycin, a life-saving transplant medicine a scientist once hid in his home freezer to save it.",
          "It produced Rongorongo, one of Earth's last undeciphered writing systems, carved in alternating upside-down lines on wooden tablets.",
          "Excavations starting in 2010 proved its famous buried stone carvings actually have full torsos, shoulders, and back carvings underground.",
          "Archaeologists in 2012 used ropes to 'walk' a multi-ton replica statue upright across this remote Polynesian island off Chile."
        ],
        "funTakeaway": "Rapa Nui soil gave the world the life-saving transplant drug rapamycin—and astronauts on the ISS are often closer to the island than any other humans!"
    },
    "ae0eab16-e9b8-11f1-96ef-471dd5d6f840": {
        "category": "Animals",
        "cueSeconds": 260,
        "question": "Why do raccoons like viral Seattle celebrity Jimothy actually dunk their food in water ('dousing')?",
        "options": [
          "To wash dirt and bacteria off before eating",
          "To soften their paw pads and heighten their sense of touch",
          "Because they lack salivary glands to swallow dry food",
          "To cool down hot trash from restaurant dumpsters"
        ],
        "correctIndex": 1,
        "explanation": "Raccoons aren't actually washing their food! Dunking ('dousing') softens the outer skin on their ultra-sensitive five-toed paw pads, supercharging their sense of touch so they can inspect a snack's texture and edibility!",
        "vaultBonus": {
          "cueSeconds": 140,
          "question": "How much money did Seattle's 'Jimothy Summer' celebration help raise for the Ballard Food Bank after a painting of the viral raccoon sparked matching donations?",
          "options": [
            "About $5,000",
            "Roughly $25,000",
            "More than $250,000 (a quarter of a million dollars)",
            "Exactly $10,000"
          ],
          "correctIndex": 2,
          "explanation": "After artist Ryan Henry Ward sold a painting of Jimothy for over $6,500, matching community and business donations surged past $250,000 for the Ballard Food Bank!"
        },
        "topic": "Jimothy",
        "aliases": ["Jimothy the Raccoon", "Raccoons", "Ballard Raccoon"],
        "clues": [
          "Google added an animated version of him running across search results, and NASA Earth even shared an astronaut photo of his city from space.",
          "Likely living with rare short-spine syndrome, his compact silhouette sparked a 2026 citywide Seattle celebration complete with an 8-bit video game and mural.",
          "A $6,500 painting of him triggered matching gifts that raised over a quarter of a million dollars for the Ballard Food Bank.",
          "In a 1907 study, his species cracked complex puzzle boxes in under ten tries and remembered the solutions over a year later.",
          "This viral Seattle raccoon spotlighted 'dousing'—dunking food in water not to wash it, but to heighten sensitive paw-pad touch!"
        ],
        "funTakeaway": "Viral Seattle raccoon Jimothy helped raise over $250,000 for the Ballard Food Bank—and raccoons dunk food to boost their paw touch, not wash it!"
    },
    "bf8e1f52-e94f-11f1-b2be-03fc0e780d57": {
        "category": "History",
        "cueSeconds": 220,
        "question": "In what year did American Thanksgiving finally become an official federal holiday written into law?",
        "options": [
          "1621",
          "1789",
          "1863",
          "1941"
        ],
        "correctIndex": 3,
        "explanation": "Although George Washington issued a 1789 proclamation and Abraham Lincoln set a regular November date in 1863 after Sarah Josepha Hale's campaign, Thanksgiving didn't become federal law until 1941 after public uproar over a date change!",
        "vaultBonus": {
          "cueSeconds": 430,
          "question": "How much did Rhode Island gardener Ron Wallace's world-record giant pumpkin weigh in October 2026?",
          "options": [
            "1,450 pounds",
            "2,210 pounds",
            "3,156 pounds",
            "4,020 pounds"
          ],
          "correctIndex": 2,
          "explanation": "In October 2026, Ron Wallace shattered the world record with a colossal 3,156-pound pumpkin—beating a record set just one week earlier by nearly 300 pounds!"
        },
        "topic": "Thanksgiving Table Fun Facts",
        "aliases": ["Thanksgiving Table", "Thanksgiving", "Commensality"],
        "clues": [
          "Sharing a meal around the same table has a scientific name—commensality—and Harvard studies show open-ended follow-up questions boost table likability.",
          "The 1621 Plymouth feast was actually forgotten for ~200 years, and the holiday didn't become federal law until 1941.",
          "Conversation starters from this episode include Ron Wallace's 3,156-pound world-record pumpkin and early European critics mocking dinner forks.",
          "It connects holiday kitchens to outer space, where NASA grew mini potatoes aboard the Space Shuttle Columbia in 1995.",
          "Loaded with sea otter 'rafts' and Percy Spencer's melted candy bar, this episode is built for lively November dinner conversation!"
        ],
        "funTakeaway": "American Thanksgiving wasn't federal law until 1941—and Harvard research shows asking open-ended follow-up questions makes any dinner table warmer!"
    },
    "5ec67bea-e870-11f1-817c-a3fd9dfb8ac6": {
        "category": "Foods",
        "cueSeconds": 190,
        "question": "Why did 1880s Victorian etiquette guides push Americans to say 'dressing' instead of 'stuffing' at the dinner table?",
        "options": [
          "Because 'stuffing' sounded too impolite for refined dining",
          "Because 'dressing' meant it contained olive oil and vinegar",
          "Because 'stuffing' was trademarked by a New York bakery",
          "Because British royal chefs banned the word 'stuffing'"
        ],
        "correctIndex": 0,
        "explanation": "In the 1880s, Victorian etiquette books deemed the word 'stuffing' too coarse and impolite for polite dinner conversation—though today the USDA defines stuffing as cooked inside the bird and dressing as baked in a pan!",
        "vaultBonus": {
          "cueSeconds": 390,
          "question": "How many different birds did an extravagant 1807 French cookbook recipe stuff inside one another—foreshadowing the modern turducken?",
          "options": [
            "5 birds",
            "9 birds",
            "17 birds",
            "24 birds"
          ],
          "correctIndex": 2,
          "explanation": "An 1807 French gastronomic recipe packed 17 different birds inside one another, inspiring today's turducken! Later, home economist Ruth Siems engineered Stove Top mix in 1972."
        },
        "topic": "Stuffing",
        "aliases": ["Dressing", "Turkey Stuffing", "Stove Top"],
        "clues": [
          "This culinary tradition even gave English the word 'farce,' from the Latin verb 'farcire' meaning to cram.",
          "In the 1880s, Victorian etiquette guides urged diners to use a politer synonym instead of this common name.",
          "An ancient Roman cookbook included recipes for filling chicken and dormice this way, and an 1807 French recipe nested 17 birds inside each other.",
          "Home economist Ruth Siems engineered quick-hydrating bread crumbs for Stove Top in 1972—selling ~60 million boxes each November.",
          "Oven-drying half-inch bread cubes at 250°F for 40 minutes turns this classic Thanksgiving side into broth-soaking sponges."
        ],
        "funTakeaway": "Victorian etiquette guides invented 'dressing' because 'stuffing' sounded impolite—and oven-drying bread cubes at 250°F makes homemade stuffing unbeatable!"
    },
    "d9471340-e7a1-11f1-83b4-7789c2b9fc75": {
        "category": "History",
        "cueSeconds": 265,
        "question": "In what language was the very first Bible ever printed in North America published in 1663?",
        "options": [
          "English",
          "Latin",
          "Wôpanâak (the Wampanoag language)",
          "Spanish"
        ],
        "correctIndex": 2,
        "explanation": "Printed in Cambridge, Massachusetts in 1663, the very first Bible printed in North America was in the Wôpanâak language—more than a century before an English Bible was printed on the continent—and it later helped revive native Wôpanâak speakers starting in 1993!",
        "vaultBonus": {
          "cueSeconds": 140,
          "question": "What does the name 'Wampanoag' translate to in English?",
          "options": [
            "Keepers of the Bay",
            "People of the First Light",
            "Builders of the Cedar",
            "Guardians of the Harvest"
          ],
          "correctIndex": 1,
          "explanation": "Wampanoag means 'People of the First Light,' reflecting their homeland of over 12,000 years along southeastern Massachusetts, Cape Cod, and eastern Rhode Island!"
        },
        "topic": "The Wampanoag People",
        "aliases": ["Wampanoag", "Wampanoag People", "Wopanâak"],
        "clues": [
          "Their name translates to 'People of the First Light,' honoring more than 12,000 years along southeastern Massachusetts and Cape Cod.",
          "Communities were led by consensus leaders called sachems—including female leaders known as sunksquas—living in cedar homes called wetus.",
          "In 1663, the very first Bible ever printed in North America was published in their language, over a century before an English one.",
          "Using 17th-century deeds, letters, and that 1663 book, a 1993 reclamation project compiled a 10,000-word dictionary and raised new native speakers after 150 years.",
          "In 1621, Great Sachem Ousamequin (Massasoit) and ~90 of their men shared a three-day harvest feast with the Mayflower settlers."
        ],
        "funTakeaway": "The very first Bible printed in North America (1663) was in Wôpanâak—and helped the Wampanoag Nation revive fluent native speakers after 150 years!"
    }
}

def main():
    rss_new = json.load(open(NEW_RSS_PATH, "r", encoding="utf-8"))
    questions = json.load(open(QUESTIONS_PATH, "r", encoding="utf-8"))
    puzzles = json.load(open(PUZZLES_PATH, "r", encoding="utf-8"))

    known_q = {q["guid"] for q in questions}
    known_p = {p["guid"] for p in puzzles}

    added_q = 0
    added_p = 0

    # Insert oldest-to-newest at index 0 so final order matches RSS (newest first!)
    for ep in reversed(rss_new):
        guid = ep["guid"]
        meta = CRAFTED.get(guid)
        if not meta:
            print(f"WARN: No crafted entry for {guid} ({ep['title']})")
            continue

        title = meta.get("title_fix") or re.sub(r"\s+", " ", ep["title"]).strip()
        art = ep["artworkUrl"] or DEFAULT_ART

        if guid not in known_q:
            q_entry = {
                "guid": guid,
                "title": title,
                "pubDate": ep["pubDate"],
                "durationSec": ep["durationSec"],
                "artworkUrl": art,
                "audioUrl": ep["audioUrl"],
                "appleUrl": ep["appleUrl"],
                "category": meta["category"],
                "cueSeconds": meta["cueSeconds"],
                "question": meta["question"],
                "options": meta["options"],
                "correctIndex": meta["correctIndex"],
                "explanation": meta["explanation"],
                "vaultBonus": meta["vaultBonus"],
            }
            questions.insert(0, q_entry)
            known_q.add(guid)
            added_q += 1

        if guid not in known_p:
            p_entry = {
                "id": 0,
                "guid": guid,
                "topic": meta["topic"],
                "aliases": meta["aliases"],
                "title": title,
                "pubDate": ep["pubDate"],
                "durationSec": ep["durationSec"],
                "category": meta["category"],
                "artworkUrl": art,
                "audioUrl": ep["audioUrl"],
                "appleUrl": ep["appleUrl"],
                "cueSeconds": meta["cueSeconds"],
                "featured": True,
                "pattern": make_pattern(meta["topic"]),
                "clues": meta["clues"],
                "funTakeaway": meta["funTakeaway"],
            }
            puzzles.insert(0, p_entry)
            known_p.add(guid)
            added_p += 1

    # Re-number puzzle IDs cleanly 1..N
    for i, p in enumerate(puzzles):
        p["id"] = i + 1

    with open(QUESTIONS_PATH, "w", encoding="utf-8") as f:
        json.dump(questions, f, indent=2, ensure_ascii=False)
    with open(PUZZLES_PATH, "w", encoding="utf-8") as f:
        json.dump(puzzles, f, indent=2, ensure_ascii=False)

    print(f"✓ Prepended {added_q} new trivia episodes -> total {len(questions)}")
    print(f"✓ Prepended {added_p} new 5-Clues puzzles -> total {len(puzzles)}")

if __name__ == "__main__":
    main()
