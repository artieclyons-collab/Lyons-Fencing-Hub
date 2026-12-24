// ---------- constants ----------
export const JOB_TYPES = ["Timber fencing", "Colorbond", "Aluminium fencing", "Chain wire fencing", "Gates", "Retaining wall", "Repairs", "Other"];
export const LEAD_STATUSES = ["New", "Contacted", "Quoted", "Won", "Lost"];
export const QUOTE_STATUSES = ["Draft", "Sent", "Accepted", "Declined"];
export const INVOICE_STATUSES = ["Unpaid", "Paid", "Overdue"];
export const EXPENSE_CATEGORIES = ["Materials", "Fuel", "Tipping/waste", "Tools/Equipment", "Subcontractor", "Insurance", "Other"];

// Hourly pay options for employees on a job (used in the quote's "Your costs" labour estimate).
export const LABOUR_RATES = [
  { id: "labourer", label: "Labourer (cash)", rate: 35 },
  { id: "cash", label: "Cash", rate: 40 },
  { id: "abn", label: "ABN", rate: 50 },
];

// ---------- branding & business details ----------
export const BIZ = {
  name: "Lyons Fencing & Services",
  abn: "81431302746",
  email: "Lyonsfencingservices@gmail.com",
  phone: "0424126358",
  website: "lyonsfencingservices.com.au",
  // The link clients tap to leave a Google review (Google Business Profile → "Ask for reviews" → copy link). Leave empty and review requests just leave the link out.
  reviewUrl: "https://www.google.com/maps?cid=7333166478457889473", // your Google Maps listing (shows the reviews and a Write a review button)
  bankAccountName: "Artie Lyons",
  bsb: "033091",
  accountNumber: "624548",
};

// Pulled from your real quotes — same wording every time so it reads consistent to clients
export const STANDARD_TERMS = [
  "Utilities: Water and electricity to be provided by client.",
  "Site preparation: All attachments and obstructions must be removed from existing fence before works commence.",
  "Access: Trees, branches and plants close to the fence line must be trimmed back so there is a clear, straight line to work along, with at least 0.3m clear either side of the boundary.",
  "Excavated soil: All soil excavated from post holes will be dispersed around the property.",
  "Extras: Anything not listed in this quote is separate to the quoted work and is paid for as agreed by both parties.",
  "Materials: Materials remain the property of Lyons Fencing & Services until paid in full, whether installed or not, including delivery costs.",
  "Change of mind: A 10% restock fee applies for change of mind regarding colour, height, or profile after materials have been ordered.",
  "Delays: Lyons Fencing & Services is not responsible for delays caused by weather, supplier issues, or unforeseen circumstances.",
  "Insurance: Lyons Fencing & Services is fully insured with $5 million public liability cover.",
  "Warranty: All workmanship guaranteed for 24 months from completion date.",
  "Social media: We may film or photograph the works on site to share on social media. If you'd prefer your property isn't included, please let us know before works commence.",
  "Deposit: 10% deposit is fully refundable until materials are ordered. After that, the change of mind fee applies.",
];

export const UNDERGROUND_DISCLAIMER = "A Before You Dig Australia search will be conducted prior to works. Lyons Fencing & Services is not liable for unmarked or inaccurately located underground services. Any required repairs will incur additional charges.";

// Common note snippets, one tap to insert
export const NOTE_SNIPPETS = [
  "All timber fence palings (100x16mm) and rails (75x38mm) are H3 treated pine.",
  "Timber fence posts (100x75mm) are H4 treated hardwood.",
  "Concrete is rapid-set concrete with a minimum of 2x 20kg bags per hole.",
  "All measurements are an estimate, and the final invoice will be adjusted accordingly by the rate per metre.",
];

// Job line templates, wording and rates drawn from your actual past quotes — a starting point, not gospel.
// Each fence height/style has its own template (height is baked into the label, wording and rate).
// A {height} placeholder in desc, or a rateFn, still works if a template ever wants to follow the Fence height field.
// materialCost = your materials cost per metre inc GST, excluding screws and nails. timberStyle ("butted" | "lapped")
// tells the quote form to add screws + nails per metre on top, priced from the Materials list.
export const JOB_TEMPLATES = [
  { label: "Timber fence removal", desc: "Removal and disposal of existing timber fence.", unit: "m", rate: 25 },
  { label: "Timber + chain wire fence removal", desc: "Removal and disposal of existing timber and chain wire fence.", unit: "m", rate: 20 },
  { label: "Butted paling timber fence installation 1.8m", desc: "Supply and installation of butted paling timber fence at 1.8 metres high with 600mm deep concrete footings. Hardwood fence posts spaced approximately 2.4 metres apart with treated pine fence rails and 75mm batten screws screwed into the post. All the treated pine fence palings are nailed into the rails using a coil nail gun.", unit: "m", rate: 150, materialCost: 72, timberStyle: "butted" },
  { label: "Butted paling timber fence installation 2.1m", desc: "Supply and installation of butted paling timber fence at 2.1 metres high with 600mm deep concrete footings. Hardwood fence posts spaced approximately 2.4 metres apart with treated pine fence rails and 75mm batten screws screwed into the post. All the treated pine fence palings are nailed into the rails using a coil nail gun.", unit: "m", rate: 180, materialCost: 83.5, timberStyle: "butted" },
  { label: "Butted paling timber fence installation w/ sleeper 2m", desc: "Supply and installation of butted paling timber fence at 2 metres high with 600mm deep concrete footings. 200mm treated pine timber sleepers screwed into the fence posts with 1.8 metre fence palings on top bringing the total height to 2 metres high. Hardwood fence posts spaced approximately 2.4 metres apart with treated pine fence rails and 75mm batten screws screwed into the post. All the treated pine fence palings are nailed into the rails using a coil nail gun.", unit: "m", rate: 180, materialCost: 86, timberStyle: "butted" },
  { label: "Lapped & capped timber fence installation 1.8m", desc: "Supply and installation of lapped and capped paling timber fence at 1.8 metres high with 600mm deep concrete footings. Hardwood fence posts spaced approximately 2.4 metres apart with 75mm batten screws screwing the fence rails into the fence posts. Fence rails to be used as capping. Fence palings nailed into the fence rails using a coil nail gun.", unit: "m", rate: 195, materialCost: 85, timberStyle: "lapped" },
  { label: "Good neighbour timber fence installation 1.8m", desc: "Supply and installation of good neighbour paling timber fence at 1.8 metres high with 600mm deep concrete footings. Hardwood fence posts spaced approximately 2.4 metres apart with 75mm batten screws screwing the fence rails into the fence posts. Fence palings nailed into the fence rails using a coil nail gun.", unit: "m", rate: 190, materialCost: 85, timberStyle: "lapped" },
  { label: "Lapped & capped timber fence installation 2.1m", desc: "Supply and installation of lapped and capped paling timber fence at 2.1 metres high with 600mm deep concrete footings. Hardwood fence posts spaced approximately 2.4 metres apart with 75mm batten screws screwing the fence rails into the fence posts. Fence rails to be used as capping. Fence palings nailed into the fence rails using a coil nail gun.", unit: "m", rate: 225, materialCost: 99, timberStyle: "lapped" },
  { label: "Good neighbour timber fence installation 2.1m", desc: "Supply and installation of good neighbour paling timber fence at 2.1 metres high with 600mm deep concrete footings. Hardwood fence posts spaced approximately 2.4 metres apart with 75mm batten screws screwing the fence rails into the fence posts. Fence palings nailed into the fence rails using a coil nail gun.", unit: "m", rate: 220, materialCost: 99, timberStyle: "lapped" },
  { label: "Lapped & capped timber fence installation w/ sleeper 2m", desc: "Supply and installation of lapped and capped paling timber fence at 2 metres high with 600mm deep concrete footings. 200mm treated pine timber sleepers screwed into the fence posts with 1.8 metre fence palings on top bringing the total height to 2 metres high. Hardwood fence posts spaced approximately 2.4 metres apart with 75mm batten screws screwing the fence rails into the fence posts. Fence rails to be used as capping. Fence palings nailed into the fence rails using a coil nail gun.", unit: "m", rate: 225, materialCost: 99, timberStyle: "lapped" },
  { label: "Good neighbour timber fence installation w/ sleeper 2m", desc: "Supply and installation of good neighbour paling timber fence at 2 metres high with 600mm deep concrete footings. 200mm treated pine timber sleepers screwed into the fence posts with 1.8 metre fence palings on top bringing the total height to 2 metres high. Hardwood fence posts spaced approximately 2.4 metres apart with 75mm batten screws screwing the fence rails into the fence posts. Fence palings nailed into the fence rails using a coil nail gun.", unit: "m", rate: 220, materialCost: 99, timberStyle: "lapped" },
  { label: "Colorbond fence installation 1.8m", desc: "Supply and installation of Colorbond fence at 1.8 metres high with 1800mm Colorbond sheets and 600mm deep concrete footings.", unit: "m", rate: 135, materialCost: 61 },
  { label: "Colorbond fence installation 2.1m", desc: "Supply and installation of Colorbond fence at 2.1 metres high with 2100mm Colorbond sheets and 600mm deep concrete footings.", unit: "m", rate: 160, materialCost: 71.5 },
  { label: "Colorbond fence installation w/ sleeper 2m", desc: "Supply and installation of Colorbond fence at 2 metres high with 1800mm Colorbond sheets and 600mm deep concrete footings. Installation of 200mm treated pine timber sleepers underneath the Colorbond fence bringing the total height to 2 metres high.", unit: "m", rate: 165, materialCost: 75 },
  { label: "Raked Colorbond fence installation 1.8m", desc: "Supply and installation of Colorbond fence at 1.8 metres high with 2100mm Colorbond sheets cut on a rake to suit the gradient of the land and 600mm deep concrete footings.", unit: "m", rate: 165, materialCost: 68 },
  { label: "Raked Colorbond fence installation w/ sleeper 2m", desc: "Supply and installation of Colorbond fence at 2 metres high with 1800mm Colorbond sheets cut on a rake to suit the gradient of the land and 600mm deep concrete footings. Installation of 200mm treated pine timber sleepers underneath the Colorbond fence bringing the total height to 2 metres high.", unit: "m", rate: 195, materialCost: 78 },
  { label: "Stepped Colorbond fence installation 1.8m", desc: "Supply and installation of Colorbond fence at 1.8 metres high with 1800mm Colorbond sheets, stepped to suit the gradient of the land, and 600mm deep concrete footings.", unit: "m", rate: 140, materialCost: 61 },
  { label: "Stepped Colorbond fence installation w/ sleeper 2m", desc: "Supply and installation of Colorbond fence at 2 metres high with 1800mm Colorbond sheets, stepped to suit the gradient of the land, and 600mm deep concrete footings. Installation of 200mm treated pine timber sleepers underneath the Colorbond fence, cut on an angle to suit the gap, bringing the total height to 2 metres high.", unit: "m", rate: 170, materialCost: 75 },
  // Repair under an existing Colorbond fence: the treated pine sleepers rot out. The bottom Colorbond rail is screwed into the sleeper.
  { label: "Colorbond fence soil dig back (sleeper repair)", desc: "Digging back and removal of soil along the base of the existing Colorbond fence to allow the treated pine timber sleepers to be replaced. Removal and disposal of existing timber sleepers.", unit: "m", rate: 50 },
  { label: "Colorbond fence sleeper replacement", desc: "Removal of the existing treated pine timber sleepers beneath the Colorbond fence and supply and installation of new treated pine timber sleepers, screwed from the bottom Colorbond rail into the timber sleeper.", unit: "m", rate: 0, materialParts: [{ qty: 0.42, terms: [["sleeper","2.4m"]] }, { qty: 4, terms: [["batten"]] }] },
  { label: "Aluminium slat fence installation 1.8m (65mm slats)", desc: "Supply and installation of 65mm aluminium slat fence at 1.8 metres high with 10mm gaps between the slats. Powder coated aluminium slats are fixed into 50x50mm aluminium posts with a concealed fixing system, set in 600mm deep concrete footings. Posts spaced approximately 2 metres apart.", unit: "m", rate: 850, materialCost: 390 },
  { label: "Aluminium slat fence installation 1.8m (90mm slats)", desc: "Supply and installation of 90mm aluminium slat fence at 1.8 metres high with 10mm gaps between the slats. Powder coated aluminium slats are fixed into 50x50mm aluminium posts with a concealed fixing system, set in 600mm deep concrete footings. Posts spaced approximately 2 metres apart.", unit: "m", rate: 800, materialCost: 365 },
  // Future Fence (futurefence.com.au, Geebung QLD) prefabricated batten panels, 2.2m wide, regular prices inc GST (Nov 2026): 1800 panel $700 + caps $50 + brackets about $20,
  // 50x100 in-ground post 2400mm $109.95 (one per panel), concrete 2 bags per post. About $410/m in materials; priced at roughly 1.6x that.
  { label: "Future Fence aluminium batten fence installation 1.8m", desc: "Supply and installation of Future Fence prefabricated aluminium batten fence panels at 1.8 metres high with 40mm battens and 30mm gaps between the battens. Powder coated aluminium panels are fixed to 50x100mm aluminium posts with aluminium brackets, set in 600mm deep concrete footings. Posts spaced approximately 2.2 metres apart.", unit: "m", rate: 650, materialCost: 410 },
  // Future Fence batten gate (Nov 2026, regular prices inc GST): gate kit 1800 high up to 1180mm wide $560, LokkLatch Deluxe $114.95, TruClose hinges about $86,
  // two 50x100 in-ground posts $219.90, concrete about $40: about $1,020 in materials, priced like your Oxworks slat gates.
  { label: "Future Fence aluminium batten pedestrian gate 1.8m (up to 1180mm wide)", desc: "Supply and installation of a Future Fence aluminium batten pedestrian gate (up to 1.18 metres wide x 1.8 metres high) with 40mm battens and a powder coated aluminium frame, fixed between aluminium posts set in concrete. Supply and installation of a D&D LokkLatch lockable latch and TruClose self-closing hinges.", unit: "job", rate: 2100, materialParts: [{ qty: 1, terms: [["future fence single gate"]] }, { qty: 1, terms: [["future fence lokklatch"]] }, { qty: 1, terms: [["future fence d&d truclose"]] }, { qty: 2, terms: [["future fence in-ground post","2400"]] }, { qty: 4, terms: [["rapid set"],["concrete","20kg"]] }] },
  // Future Fence gate options. Attached versions use one post (about $110 less in materials, priced $200 under the two-post gate); the double gate is the 1800 high pair. Check the prices.
  { label: "Future Fence aluminium batten pedestrian gate w/ post attached to house", desc: "Supply and installation of a Future Fence aluminium batten pedestrian gate at 1.8 metres high (up to 1180mm wide), with one gate post set in concrete and the gate latching to a post fixed to the house. Includes a LokkLatch and self-closing hinges.", unit: "job", rate: 1900, materialParts: [{ qty: 1, terms: [["future fence single gate"]] }, { qty: 1, terms: [["future fence lokklatch"]] }, { qty: 1, terms: [["future fence d&d truclose"]] }, { qty: 1, terms: [["future fence in-ground post","2400"]] }, { qty: 2, terms: [["rapid set"],["concrete","20kg"]] }] },
  { label: "Future Fence aluminium batten pedestrian gate w/ post attached to fence", desc: "Supply and installation of a Future Fence aluminium batten pedestrian gate at 1.8 metres high (up to 1180mm wide), with one gate post set in concrete and the other side fixed to the fence. Includes a LokkLatch and self-closing hinges.", unit: "job", rate: 1900, materialParts: [{ qty: 1, terms: [["future fence single gate"]] }, { qty: 1, terms: [["future fence lokklatch"]] }, { qty: 1, terms: [["future fence d&d truclose"]] }, { qty: 1, terms: [["future fence in-ground post","2400"]] }, { qty: 2, terms: [["rapid set"],["concrete","20kg"]] }] },
  { label: "Future Fence aluminium batten double gate 1.8m", desc: "Supply and installation of Future Fence aluminium batten double gates at 1.8 metres high, with two gate posts set in concrete. Includes a LokkLatch, self-closing hinges and a drop bolt.", unit: "job", rate: 3200, materialParts: [{ qty: 1, terms: [["future fence double gates"]] }, { qty: 1, terms: [["future fence lokklatch"]] }, { qty: 2, terms: [["future fence d&d truclose"]] }, { qty: 2, terms: [["future fence in-ground post","2400"]] }, { qty: 1, terms: [["drop bolt"]] }, { qty: 4, terms: [["rapid set"],["concrete","20kg"]] }] },
  { label: "Aluminium slat panels 550mm high on a wall (90mm slats)", desc: "Supply and installation of 90mm aluminium slat panels at 550mm high with a concealed fixing system. Powder coated aluminium slats are fixed between 50x50mm aluminium posts, with the posts fixed to the top of the existing wall using base plates screwed down into the wall. Panels spaced approximately 2.3 metres apart.", unit: "m", rate: 325, materialCost: 145 },
  { label: "Aluminium slat pedestrian gate 930 x 1800mm (65mm slats)", desc: "Supply and installation of an aluminium slat pedestrian gate (930mm wide x 1.8 metres high) with 65mm slats, a powder coated aluminium frame and aluminium posts set in concrete. Supply and installation of a D&D LokkLatch lockable latch and TruClose self-closing hinges.", unit: "job", rate: 2000, materialParts: [{ qty: 1, terms: [["65mm slat gate","930"]] }, { qty: 1, terms: [["lokklatch deluxe & truclose"]] }, { qty: 1, terms: [["conceal fix plain post"]] }, { qty: 4, terms: [["rapid set"],["concrete","20kg"]] }] },
  { label: "Aluminium slat pedestrian gate 930 x 1800mm (90mm slats)", desc: "Supply and installation of an aluminium slat pedestrian gate (930mm wide x 1.8 metres high) with 90mm slats, a powder coated aluminium frame and aluminium posts set in concrete. Supply and installation of a D&D LokkLatch lockable latch and TruClose self-closing hinges.", unit: "job", rate: 2100, materialParts: [{ qty: 1, terms: [["90mm slat gate","930"]] }, { qty: 1, terms: [["lokklatch deluxe & truclose"]] }, { qty: 1, terms: [["conceal fix plain post"]] }, { qty: 4, terms: [["rapid set"],["concrete","20kg"]] }] },
  { label: "Aluminium slat driveway gate 1720 x 1800mm (65mm slats)", desc: "Supply and installation of an aluminium slat driveway gate (1720mm wide x 1.8 metres high) with 65mm slats, a powder coated aluminium frame and aluminium posts set in concrete. Supply and installation of a D&D LokkLatch lockable latch and TruClose self-closing hinges.", unit: "job", rate: 2500, materialParts: [{ qty: 1, terms: [["65mm slat gate","1720"]] }, { qty: 1, terms: [["lokklatch deluxe & truclose"]] }, { qty: 1, terms: [["conceal fix plain post"]] }, { qty: 1, terms: [["drop bolt"]] }, { qty: 4, terms: [["rapid set"],["concrete","20kg"]] }] },
  { label: "Aluminium slat driveway gate 1720 x 1800mm (90mm slats)", desc: "Supply and installation of an aluminium slat driveway gate (1720mm wide x 1.8 metres high) with 90mm slats, a powder coated aluminium frame and aluminium posts set in concrete. Supply and installation of a D&D LokkLatch lockable latch and TruClose self-closing hinges.", unit: "job", rate: 2500, materialParts: [{ qty: 1, terms: [["90mm slat gate","1720"]] }, { qty: 1, terms: [["lokklatch deluxe & truclose"]] }, { qty: 1, terms: [["conceal fix plain post"]] }, { qty: 1, terms: [["drop bolt"]] }, { qty: 4, terms: [["rapid set"],["concrete","20kg"]] }] },
  { label: "Colorbond pedestrian gate w/ post attached to house", desc: "Supply and installation of Colorbond pedestrian gate at 1.8 metres high with one of the posts attached to the house. Supply and installation of D-latch with a striker to allow the gate to be locked and opened from either side.", unit: "job", rate: 950, materialParts: [{ qty: 1, terms: [["colorbond gate post","2.4h"]] }, { qty: 1, terms: [["colorbond gate style"]] }, { qty: 1, terms: [["colorbond sheet","1.8h"]] }, { qty: 1, terms: [["gate hinge pair"]] }, { qty: 1, terms: [["gate d-latch"]] }, { qty: 1, terms: [["d-latch striker cover"]] }, { qty: 2, terms: [["rapid set"],["concrete","20kg"]] }] },
  { label: "Colorbond pedestrian gate w/ post attached to fence", desc: "Supply and installation of Colorbond pedestrian gate at 1.8 metres high with one of the posts attached to the fence. Supply and installation of D-latch with a striker to allow the gate to be locked and opened from either side.", unit: "job", rate: 950, materialParts: [{ qty: 1, terms: [["colorbond gate post","2.4h"]] }, { qty: 1, terms: [["colorbond gate style"]] }, { qty: 1, terms: [["colorbond sheet","1.8h"]] }, { qty: 1, terms: [["gate hinge pair"]] }, { qty: 1, terms: [["gate d-latch"]] }, { qty: 1, terms: [["d-latch striker cover"]] }, { qty: 2, terms: [["rapid set"],["concrete","20kg"]] }] },
  { label: "Colorbond pedestrian gate", desc: "Supply and installation of Colorbond pedestrian gate at 1.8 metres high with two gate posts set in concrete. Supply and installation of D-latch with a striker to allow the gate to be locked and opened from either side.", unit: "job", rate: 950, materialParts: [{ qty: 2, terms: [["colorbond gate post","2.4h"]] }, { qty: 1, terms: [["colorbond gate style"]] }, { qty: 1, terms: [["colorbond sheet","1.8h"]] }, { qty: 1, terms: [["gate hinge pair"]] }, { qty: 1, terms: [["gate d-latch"]] }, { qty: 1, terms: [["d-latch striker cover"]] }, { qty: 4, terms: [["rapid set"],["concrete","20kg"]] }] },
  { label: "Timber pedestrian gate w/ post attached to fence", desc: "Supply and installation of timber pedestrian gate at 1.8 metres high with a galvanised steel gate frame and one of the posts attached to the fence. Supply and installation of D-latch with a hole drilled into timber to allow the gate to be locked and opened from either side.", unit: "job", rate: 950, materialParts: [{ qty: 1, terms: [["steel gate frame"]] }, { qty: 10, terms: [["paling","1.8m"]] }, { qty: 1, terms: [["post","hardwood","2.4m"]] }, { qty: 1, terms: [["gate hinge pair"]] }, { qty: 1, terms: [["gate d-latch"]] }, { qty: 60, terms: [["nail"]] }, { qty: 2, terms: [["rapid set"],["concrete","20kg"]] }] },
  { label: "Timber pedestrian gate", desc: "Supply and installation of timber pedestrian gate at 1.8 metres high with a galvanised steel gate frame and two gate posts set in concrete. Supply and installation of D-latch with a hole drilled into timber to allow the gate to be locked and opened from either side.", unit: "job", rate: 950, materialParts: [{ qty: 1, terms: [["steel gate frame"]] }, { qty: 10, terms: [["paling","1.8m"]] }, { qty: 2, terms: [["post","hardwood","2.4m"]] }, { qty: 1, terms: [["gate hinge pair"]] }, { qty: 1, terms: [["gate d-latch"]] }, { qty: 60, terms: [["nail"]] }, { qty: 4, terms: [["rapid set"],["concrete","20kg"]] }] },
  { label: "Timber pedestrian gate w/ post attached to house", desc: "Supply and installation of timber pedestrian gate at 1.8 metres high with a galvanised steel gate frame and one of the posts attached to the house. Supply and installation of D-latch with a hole drilled into timber to allow the gate to be locked and opened from either side.", unit: "job", rate: 950, materialParts: [{ qty: 1, terms: [["steel gate frame"]] }, { qty: 10, terms: [["paling","1.8m"]] }, { qty: 1, terms: [["post","hardwood","2.4m"]] }, { qty: 1, terms: [["gate hinge pair"]] }, { qty: 1, terms: [["gate d-latch"]] }, { qty: 60, terms: [["nail"]] }, { qty: 2, terms: [["rapid set"],["concrete","20kg"]] }] },
  // Posts of a retaining wall (hardwood sleeper posts), not a fence. Price not set yet (0): Artie to set it.
  { label: "Hardwood sleeper post replacement (retaining wall)", desc: "Supply and installation of hardwood sleeper post(s) for the retaining wall.", unit: "post", rate: 220, materialParts: [{ qty: 0.34, terms: [["post","hardwood","2.4m"]] }, { qty: 1, terms: [["rapid set"],["concrete","20kg"]] }] },
  { label: "Timber gate return post installation", desc: "Supply and installation of hardwood gate return post(s) with 600mm deep concrete footing(s). The gate is hung from the new post(s), so it is no longer attached to the fence.", unit: "post", rate: 280, materialParts: [{ qty: 1, terms: [["post", "hardwood", "2.4m"], ["post", "2.4m"]] }, { qty: 2, terms: [["rapid set"], ["concrete", "20kg"]] }] },
  // A Colorbond fence post that has gone out of level: no new post, the existing concrete is jackhammered out and the existing post is re-concreted back level. Price not set yet (0): Artie to set it.
  { label: "Colorbond post with rail cut down", desc: "Supply and installation of new Colorbond fence post with the existing rail cut down to suit.", unit: "job", rate: 800 },
  // Metal posts put in beside an existing Colorbond fence to bring it back level: wording and price from your Reedy Creek quote
  { label: "Metal fence post (repair)", desc: "Supply and installation of 65x65mm metal powder coated posts to match the existing Colorbond fence colour and height. 100mm metal tek screws will be screwed from the neighbours side and attached to the new posts.", unit: "post", rate: 220 },
  { label: "Metal fence post (timber fence repair)", desc: "Supply and installation of 65x65mm metal post(s) with 600mm deep concrete footings. Once the concrete has set, the existing timber fence will be fixed to the new metal post(s) with 100mm metal tek screws to bring the fence back level.", unit: "post", rate: 220, materialParts: [{ qty: 1, terms: [["gate post", "2.4h"]] }, { qty: 2, terms: [["rapid set"], ["concrete", "20kg"]] }] },
  { label: "Colorbond fence post repair", desc: "Jackhammering out the existing concrete around the Colorbond fence post(s) and re-concreting the existing post(s) back level with rapid-set concrete. No new post is needed.", unit: "post", rate: 220, materialParts: [{ qty: 2, terms: [["rapid set"], ["concrete", "20kg"]] }] },
  // Damaged Colorbond sheets and rails swapped on an existing fence: ONE line ("7 new sheets and 4 new rails"). The siteNotes builder fills in the counts, the wording and the price
  // (sheetRate per sheet + railRate per rail) and lists what is used in item.mat so the Materials cost comes from your Materials list. Rates are estimates: Artie to set them.
  { label: "Colorbond sheet and rail replacement", desc: "Supply and installation of new Colorbond sheets and rails to replace the damaged sections of fence, matching the existing fence. The damaged sheets and rails will be removed and disposed of.", unit: "job", rate: 0, sheetRate: 55, railRate: 35 },
  // A post that has to come out of its old footing first (jackhammer the concrete, take the old post away): Artie charged $400 for one of these
  { label: "Timber fence post replacement (jackhammer existing footing, remove old post)", desc: "Jackhammering out the concrete from the existing footing and removal and disposal of the existing post. Supply and installation of a new hardwood fence post with 600mm deep concrete footing. Once the concrete has set, 75mm galvanised batten screws will be screwed into the new fence post to bring the fence back level.", unit: "post", rate: 400, materialParts: [{ qty: 1, terms: [["post", "hardwood", "2.4m"], ["post", "2.4m"]] }, { qty: 2, terms: [["rapid set"], ["concrete", "20kg"]] }] },
  // Bitumen paint on the hardwood posts for a longer life, an optional extra for timber jobs (offered in the quote's notes, not a line unless the client says yes): $20 + GST a post. About 0.125L a post (two coats of the in-ground part); 1L is about $24.
  { label: "Bitumen paint to hardwood posts", desc: "Two coats of bitumen paint applied to the in-ground section of each hardwood fence post (and 150mm above the ground) before it is installed, to protect the posts from rot and extend their life.", unit: "post", rate: 20, materialParts: [{ qty: 0.125, terms: [["bitumen"]] }] },
  { label: "Timber fence post replacement", desc: "Supply and installation of hardwood fence post(s) with 600mm deep concrete footings. Once the concrete has set, 75mm galvanised batten screws will be screwed into the new fence post(s) to bring the fence back level.", unit: "post", rate: 280, materialParts: [{ qty: 1, terms: [["post", "hardwood", "2.4m"], ["post", "2.4m"]] }, { qty: 2, terms: [["rapid set"], ["concrete", "20kg"]] }] }, // a 2.4m hardwood post and 2 bags of concrete per post
  // Extra on any gate that would otherwise get a D-latch: about $115 for the latch (Future Fence / D&D) against $14 for a D-latch.
  { label: "LokkLatch Deluxe upgrade", desc: "Upgrade from a D-latch to a D&D LokkLatch Deluxe gate latch, which can be locked and opened from both sides.", unit: "job", rate: 150, materialParts: [{ qty: 1, terms: [["future fence lokklatch"], ["lokklatch"]] }, { qty: -1, terms: [["gate d-latch"]] }] },
  { label: "Vegetation pruning/removal", desc: "Removal and disposal of vegetation in the way of the boundary line.", unit: "job", rate: 300 },
  { label: "Mini excavator/truck hire", desc: "Mini excavator required to dig the holes and truck to tow/remove the existing fence.", unit: "day", rate: 500 },
  { label: "Material delivery", desc: "Delivery of timber and concrete to site.", unit: "job", rate: 300 },
];

// Pulled from Bunnings cart screenshots + Our Town Fencing invoices (incl. GST, per unit)
export const PRESET_MATERIALS = [
  "100x16mm Treated Pine Paling 1.2m, 1.76, each",
  "100x16mm Treated Pine Paling 1.5m, 2.19, each",
  "100x16mm Treated Pine Paling 1.8m, 2.33, each",
  "100x16mm Treated Pine Paling 2.1m, 3.06, each",
  "100x75mm Hardwood Fence Post 2.4m, 30.58, each",
  "100x75mm Hardwood Fence Post 2.7m, 35.59, each",
  "75x38mm Treated Pine Fence Rail 4.8m, 12.27, each",
  "Bastion 20kg Rapid Set Concrete, 9.52, bag",
  "200x50mm Treated Pine Sleeper 1.8m, 18.15, each",
  "200x50mm Treated Pine Sleeper 2.4m, 24.04, each",
  "200x50mm Treated Pine Sleeper 3.0m, 30.07, each",
  "Fortress Steel Gate Frame 1650mm (E-frame end), 122.55, each",
  "Colorbond Gate Post 2.1H (65x65), 61.06, each",
  "Colorbond Gate Post 2.4H (65x65), 69.86, each",
  "Colorbond C Post 2.1H, 9.67, each",
  "Colorbond C Post 2.4H, 10.95, each",
  "Colorbond C Post 2.7H, 13.03, each",
  "Colorbond Sheet 1.8H, 20.82, each",
  "Colorbond Sheet 2.1H, 26.28, each",
  "Colorbond Sheet 2.4H (custom order, estimate), 35.00, each",
  "Colorbond Rail 2365W, 10.83, each",
  "Colorbond Rail 3125W, 14.40, each",
  "Colorbond Gate Style 50x50 Pr 1800H, 83.05, each",
  "Gate Hinge Pair 100x75, 14.39, pair",
  "Gate D-Latch & Striker, 14.39, each",
  "D-Latch Striker Cover, 1.89, each",
  "Gate Extender Handle 170mm, 2.55, each",
  "Tek Screws 16mm C4 (box), 0, box, 1",
  "Bugle Batten Screws 14G x 75mm (500 pack), 59.52, box, 500",
  "Ring Shank Coil Nails 50x2.5mm (9000 pack), 122.55, box, 9000",
  // Future Fence (prefabricated aluminium batten fencing, futurefence.com.au), Inc GST, regular prices
  "Future Fence Prefab Panel 2.2m wide x 1800 high, 700.00, each",
  "Future Fence Prefab Panel 2.2m wide x 1500 high, 625.00, each",
  "Future Fence Prefab Panel 2.2m wide x 1200 high, 545.00, each",
  "Future Fence Flat Caps 40x40mm (31 pack), 50.00, pack",
  "Future Fence Brackets 40x40mm (pack of 4), 9.95, pack",
  "Future Fence In-ground Post 50x100mm 2400, 109.95, each",
  "Future Fence In-ground Post 50x100mm 2100, 99.95, each",
  "Future Fence Single Gate 1800 high (up to 1180 wide), 560.00, each",
  "Future Fence Double Gates 1800 high, 1139.95, pair",
  "Future Fence LokkLatch Deluxe (double sided), 114.95, each",
  "Future Fence D&D TruClose Self-Closing Hinges, 85.95, pair",
  // Oxworks (aluminium slat fencing), Inc GST — stock colour, the "from" price
  "65 x 16mm Ribbed Slat 5800mm (VS5005), 59.40, each",
  "90 x 16mm Ribbed Slat 5800mm (VS5010), 72.60, each",
  "50 x 50mm Conceal Fix 1-Way Post 5800mm (VS5035), 168.30, each",
  "50 x 50mm Conceal Fix 2-Way Post 5800mm (VS5040), 192.50, each",
  "50 x 50mm Conceal Fix Plain Post 5800mm (VS5030), 119.90, each",
  "25 x 25mm Conceal Fix U-Channel 5800mm (VS5015), 48.40, each",
  "Snap-On Fixing Cover 5800mm (VS5025), 37.40, each",
  "25 x 11mm Conceal Fix Centre Mullion 5800mm (VS5020), 42.90, each",
  "50 x 50mm Post Cap Aluminium (VS5090), 9.68, each",
  "Post Cap Plastic Suits Concealed System (VS5075), 2.53, each",
  "U-Channel Cap Aluminium (VS5080), 4.51, each",
  "Centre Mullion Plastic Cap (VS5070), 1.98, each",
  "10mm Slat Spacer 50 Pack (VS5050), 20.90, each",
  "Tek Screw 10-16x16 single (HW5000), 0.10, each",
  "100 x 100mm Base Plate (VS5045), 12.65, each",
  "65mm Slat Gate 930 x 1800mm (VS5105), 423.50, each",
  "65mm Slat Gate 1720 x 1800mm (VS5115), 770.00, each",
  "90mm Slat Gate 930 x 1800mm (VS5110), 491.70, each",
  "90mm Slat Gate 1720 x 1800mm (VS5120), 770.00, each",
  "D&D LokkLatch Deluxe & TruClose Hinge Pack (HW9904), 193.60, each",
  "Concrete Post Mix 20kg (HW5505), 15.40, each",
  "M8 x 70 Concrete Fixing (FR3395), 8.80, each",
  "Stainless Steel Countersunk Screw 12Gx50 (FR6880), 1.98, each",
].join("\n");

export const statusColor = {
  New: "#7C8B85", Contacted: "#E8B923", Quoted: "#A9743C", Won: "#5A8F6E", Lost: "#C1553A",
  Draft: "#7C8B85", Sent: "#E8B923", Accepted: "#5A8F6E", Declined: "#C1553A",
  Unpaid: "#E8B923", Paid: "#5A8F6E", Overdue: "#C1553A",
};
