// Worldwide occupation / industry taxonomy (2026-12-16).
//
// The user asked for ANY country, ANY industry, ANY occupation in the
// world. A fixed list can never literally contain every occupation, so
// this module pairs two layers:
//   1. A large curated taxonomy (250+ occupations/industries) mapping
//      plain words users type -> canonical niche -> real OpenStreetMap
//      tag pairs + stored-database (Overture) category buckets + name
//      terms. Tag values follow OSM wiki conventions (shop=*, office=*,
//      craft=*, amenity=*, healthcare=*, leisure=*, tourism=*,
//      industrial=*, man_made=*); OSM allows user-defined values, so a
//      value with no mapped businesses simply returns nothing for that
//      clause — it can never invent a business.
//   2. A free-text fallback (freeTextOsmClauses) for occupations NOT in
//      the taxonomy: candidate tag values are derived from the typed
//      phrase and matched across every business tag key, plus a
//      name/operator/brand regex. So even a brand-new occupation
//      ("underwater basket weaving") is searched, not rejected.
//
// Compliance unchanged: public business listings only, contacts only
// when the business published them, never guessed.

export interface TaxonomyEntry {
  name: string;
  aliases: string[];
  tags: [string, string][];
  categories: string[]; // Overture basic_category buckets (broad; name-filtered)
  terms: string[]; // distinctive name terms, most distinctive first
}

function e(
  name: string,
  tags: string[],
  aliases: string[] = [],
  categories: string[] = ["professional_service"],
  terms: string[] = [],
): TaxonomyEntry {
  return {
    name,
    aliases,
    tags: tags.map((t) => {
      const i = t.indexOf(":");
      return [t.slice(0, i), t.slice(i + 1)] as [string, string];
    }),
    categories,
    terms: terms.length ? terms : [name, ...aliases],
  };
}

const PRO = ["professional_service"];
const HOME = ["home_service"];
const BUILD = ["building_or_construction_service"];
const SHOP = ["specialty_store"];
const FOODSHOP = ["food_and_beverage_store"];
const HEALTH = ["health_care", "medical_service", "specialized_health_care"];
const BEAUTY = ["personal_or_beauty_service", "wellness_service"];
const AUTO = ["automotive_service", "vehicle_service"];
const EDU = ["educational_service", "education"];
const FIN = ["financial_service"];
const MFG = ["manufacturer", "b2b_industrial_and_machine_service"];
const EVENT = ["event_or_party_service", "event_venue"];
const AGRI = ["agricultural_service", "farm"];

export const TAXONOMY: TaxonomyEntry[] = [
  // ---- Trades & crafts -------------------------------------------------
  e("carpenter", ["craft:carpenter"], ["carpenters", "carpentry", "woodworker", "joiner"], HOME),
  e("cabinet maker", ["craft:cabinet_maker"], ["cabinet makers", "cabinetmaker"], HOME),
  e("painter", ["craft:painter"], ["painters", "house painter", "painting contractor"], HOME),
  e("welder", ["craft:welder", "craft:metal_construction"], ["welders", "welding", "welding shop"], BUILD),
  e("blacksmith", ["craft:blacksmith"], ["blacksmiths", "forge"], BUILD),
  e("locksmith", ["craft:locksmith", "shop:locksmith"], ["locksmiths", "key cutter", "key cutting"], HOME),
  e("roofer", ["craft:roofer"], ["roofers", "roofing", "roofing contractor"], BUILD),
  e("bricklayer", ["craft:bricklayer"], ["bricklayers", "mason", "masons", "masonry"], BUILD),
  e("stonemason", ["craft:stonemason"], ["stonemasons", "stone mason", "stone cutting"], BUILD),
  e("plasterer", ["craft:plasterer"], ["plasterers", "plastering"], BUILD),
  e("tiler", ["craft:tiler"], ["tilers", "tile installer", "tiling"], BUILD),
  e("flooring installer", ["craft:floorer", "craft:carpet_layer", "shop:flooring"], ["floor installer", "carpet layer", "flooring contractor"], HOME),
  e("glazier", ["craft:glazier", "shop:glazier"], ["glaziers", "glass repair", "window repair"], HOME),
  e("upholsterer", ["craft:upholsterer"], ["upholsterers", "upholstery", "sofa repair"], HOME),
  e("tailor", ["craft:tailor", "shop:tailor"], ["tailors", "tailoring", "dressmaker", "seamstress"], BEAUTY),
  e("cobbler", ["craft:shoemaker", "shop:shoe_repair"], ["cobblers", "shoemaker", "shoe repair", "shoe maker"], SHOP),
  e("watch repair", ["shop:watch_repair", "craft:watchmaker"], ["watchmaker", "watch makers", "clock repair"], SHOP),
  e("goldsmith", ["craft:goldsmith"], ["goldsmiths", "jeweller", "jeweler"], SHOP),
  e("silversmith", ["craft:silversmith"], ["silversmiths"], SHOP),
  e("engraver", ["craft:engraver"], ["engravers", "engraving"], SHOP),
  e("sign maker", ["craft:signmaker", "shop:signs"], ["sign makers", "signage", "sign shop", "signboard"], PRO),
  e("bookbinder", ["craft:bookbinder"], ["bookbinders", "book binding"], SHOP),
  e("basket maker", ["craft:basket_maker"], ["basket makers", "basket weaving", "basketry"], SHOP),
  e("pottery", ["craft:pottery", "shop:pottery"], ["potter", "potters", "ceramics studio", "clay pottery"], SHOP),
  e("glassblower", ["craft:glassblower"], ["glassblowers", "glass blowing", "glass studio"], SHOP),
  e("scaffolder", ["craft:scaffolder"], ["scaffolders", "scaffolding"], BUILD),
  e("insulation contractor", ["craft:insulation"], ["insulation", "insulation installers"], BUILD),
  e("hvac contractor", ["craft:hvac", "craft:heating_engineer"], ["hvac", "air conditioning repair", "ac repair", "heating engineer", "aircon"], HOME),
  e("refrigeration repair", ["craft:refrigeration"], ["fridge repair", "refrigeration technician", "cold room"], HOME),
  e("chimney sweep", ["craft:chimney_sweeper"], ["chimney sweeps", "chimney cleaning"], HOME),
  e("gardener", ["craft:gardener"], ["gardeners", "gardening service", "landscaper", "landscapers", "landscaping"], HOME),
  e("tree surgeon", ["craft:tree_surgeon"], ["tree surgeons", "tree cutting", "arborist", "tree service"], HOME),
  e("pest control", ["office:pest_control", "craft:pest_control"], ["pest control service", "exterminator", "fumigation"], HOME),
  e("window cleaner", ["craft:window_cleaner"], ["window cleaners", "window cleaning"], HOME),
  e("carpet cleaner", ["office:cleaning"], ["carpet cleaning", "sofa cleaning", "deep cleaning"], HOME),
  e("appliance repair", ["shop:electronics_repair", "craft:electronics_repair"], ["appliance repair shop", "washing machine repair", "tv repair"], HOME),
  e("bicycle repair", ["shop:bicycle_repair", "shop:bicycle"], ["bicycle repair shop", "bike repair", "cycle repair"], SHOP),
  e("motorcycle repair", ["shop:motorcycle_repair", "shop:motorcycle"], ["motorcycle repair shop", "bike mechanic", "motorbike repair"], AUTO),
  e("boat builder", ["craft:boatbuilder", "industrial:shipyard"], ["boat builders", "boat repair", "shipyard", "ship repair"], MFG),
  e("sailmaker", ["craft:sailmaker"], ["sailmakers", "sail repair"], SHOP),
  e("gunsmith", ["craft:gunsmith", "shop:guns"], ["gunsmiths", "gun shop", "firearms dealer"], SHOP),
  e("knife sharpener", ["craft:knife_sharpener"], ["knife sharpening", "blade sharpening"], SHOP),
  e("embroidery", ["craft:embroidery", "shop:sewing"], ["embroidery shop", "embroidery service"], SHOP),
  e("leather worker", ["craft:leather", "shop:leather"], ["leather goods", "leather workshop", "saddler"], SHOP),
  e("farrier", ["craft:farrier"], ["farriers", "horseshoeing"], AGRI),
  e("beekeeper", ["craft:beekeeper", "shop:honey"], ["beekeepers", "honey producer", "apiary"], AGRI),
  e("tattoo studio", ["shop:tattoo"], ["tattoo", "tattoo artist", "tattoo shop", "tattoo parlour", "piercing studio"], BEAUTY),
  e("astrologer", ["office:astrologer", "shop:astrology"], ["astrologers", "astrology", "jyotish", "horoscope"], PRO),
  e("drone services", ["office:drone", "craft:drone"], ["drone pilot", "drone photography", "drone rental", "drone survey"], PRO),
  e("borehole drilling", ["craft:well_drilling"], ["borehole", "well drilling", "water drilling"], BUILD),
  e("demolition contractor", ["craft:demolition", "office:construction_company"], ["demolition", "building demolition"], BUILD),
  e("excavation contractor", ["craft:excavation", "office:construction_company"], ["excavation", "earthworks", "digger hire"], BUILD),
  e("steel fabricator", ["craft:metal_construction", "industrial:steel"], ["steel fabrication", "metal fabrication", "fabrication workshop"], MFG),
  e("aluminium fabricator", ["craft:metal_construction", "shop:windows"], ["aluminium fabrication", "aluminum fabrication", "aluminium windows"], BUILD),
  e("window installer", ["shop:windows", "craft:glazier"], ["window installers", "upvc windows", "window fitting"], HOME),
  e("kitchen installer", ["shop:kitchen", "craft:carpenter"], ["kitchen fitting", "modular kitchen", "kitchen remodel"], HOME),
  e("home renovation", ["office:construction_company", "craft:builder"], ["renovation contractor", "home remodel", "house renovation", "remodeling"], BUILD),
  e("fire safety", ["office:fire_safety", "shop:security"], ["fire extinguisher", "fire alarm", "fire protection"], PRO),
  e("elevator company", ["office:elevator", "craft:elevator"], ["elevator", "lift company", "escalator"], BUILD),
  e("solar installer", ["office:energy_supplier", "craft:solar"], ["solar panel installer", "solar company", "solar panels"], ["b2b_energy_and_utility_service"]),
  e("water tank supplier", ["shop:water_tank", "industrial:plastic"], ["water tank", "water tanks"], SHOP),

  // ---- Health & care ---------------------------------------------------
  e("nurse", ["healthcare:nurse", "amenity:clinic"], ["nurses", "nursing service", "home nursing"], HEALTH),
  e("physiotherapist", ["healthcare:physiotherapist"], ["physiotherapists", "physiotherapy clinic", "physical therapy"], HEALTH),
  e("psychologist", ["healthcare:psychologist"], ["psychologists", "psychology clinic"], HEALTH),
  e("psychotherapist", ["healthcare:psychotherapist"], ["psychotherapists", "counsellor", "counselor", "therapy clinic"], HEALTH),
  e("chiropractor", ["healthcare:chiropractor"], ["chiropractors", "chiropractic"], HEALTH),
  e("osteopath", ["healthcare:osteopath"], ["osteopaths", "osteopathy"], HEALTH),
  e("acupuncturist", ["healthcare:acupuncture"], ["acupuncturists", "acupuncture clinic"], HEALTH),
  e("nutritionist", ["healthcare:nutrition_counselling"], ["nutritionists", "dietitian", "dietician", "diet clinic"], HEALTH),
  e("speech therapist", ["healthcare:speech_therapist"], ["speech therapists", "speech therapy"], HEALTH),
  e("occupational therapist", ["healthcare:occupational_therapist"], ["occupational therapists", "occupational therapy"], HEALTH),
  e("midwife", ["healthcare:midwife"], ["midwives", "midwifery", "birthing centre", "birthing center"], HEALTH),
  e("ambulance service", ["emergency:ambulance_station", "amenity:hospital"], ["ambulance", "paramedic", "emergency medical"], HEALTH),
  e("blood bank", ["healthcare:blood_donation", "amenity:hospital"], ["blood donation", "blood centre", "blood center"], HEALTH),
  e("medical laboratory", ["healthcare:laboratory", "office:laboratory"], ["laboratory", "diagnostic lab", "pathology lab", "blood test lab"], HEALTH),
  e("radiology centre", ["healthcare:radiology"], ["radiology", "x-ray centre", "xray clinic", "mri centre", "ct scan"], HEALTH),
  e("dialysis centre", ["healthcare:dialysis"], ["dialysis", "kidney dialysis"], HEALTH),
  e("fertility clinic", ["healthcare:fertility"], ["fertility", "ivf clinic", "ivf centre"], HEALTH),
  e("dermatologist", ["healthcare:dermatology", "amenity:clinic"], ["dermatologists", "skin clinic", "skin specialist"], HEALTH),
  e("pediatrician", ["healthcare:paediatrics", "amenity:clinic"], ["pediatricians", "paediatrician", "child specialist", "children clinic"], HEALTH),
  e("cardiologist", ["healthcare:cardiology", "amenity:hospital"], ["cardiologists", "heart specialist", "cardiac centre"], HEALTH),
  e("neurologist", ["healthcare:neurology", "amenity:hospital"], ["neurologists", "neuro clinic"], HEALTH),
  e("psychiatrist", ["healthcare:psychiatry", "amenity:clinic"], ["psychiatrists", "psychiatric clinic"], HEALTH),
  e("audiologist", ["healthcare:audiologist", "shop:hearing_aids"], ["audiologists", "hearing aid", "hearing aids", "hearing clinic"], HEALTH),
  e("podiatrist", ["healthcare:podiatrist"], ["podiatrists", "foot clinic", "chiropodist"], HEALTH),
  e("massage therapist", ["shop:massage", "leisure:spa"], ["massage therapy", "massage centre", "massage center"], BEAUTY),
  e("yoga studio", ["leisure:yoga", "leisure:fitness_centre"], ["yoga", "yoga class", "yoga centre", "yoga center"], BEAUTY),
  e("pilates studio", ["leisure:pilates", "leisure:fitness_centre"], ["pilates"], BEAUTY),
  e("personal trainer", ["leisure:fitness_centre"], ["personal trainers", "fitness trainer", "gym trainer"], BEAUTY),
  e("ayurveda clinic", ["healthcare:ayurveda", "amenity:clinic"], ["ayurveda", "ayurvedic clinic", "ayurvedic medicine"], HEALTH),
  e("homeopathy clinic", ["healthcare:homeopathy", "amenity:clinic"], ["homeopathy", "homeopathic clinic"], HEALTH),
  e("naturopath", ["healthcare:naturopathy"], ["naturopaths", "naturopathy", "alternative medicine"], HEALTH),
  e("rehabilitation centre", ["healthcare:rehabilitation", "amenity:clinic"], ["rehabilitation", "rehab centre", "rehab center", "deaddiction"], HEALTH),
  e("eye hospital", ["healthcare:ophthalmology", "amenity:hospital"], ["eye clinic", "ophthalmologist", "eye specialist"], HEALTH),
  e("dental laboratory", ["craft:dental_technician", "healthcare:dentist"], ["dental lab", "dental technician"], HEALTH),

  // ---- Professional & office -------------------------------------------
  e("engineer", ["office:engineer", "company:engineering"], ["engineers", "engineering firm", "engineering company", "engineering consultancy"], PRO),
  e("civil engineer", ["office:engineer", "company:civil_engineering"], ["civil engineers", "civil engineering"], PRO),
  e("mechanical engineer", ["office:engineer"], ["mechanical engineers", "mechanical engineering"], PRO),
  e("surveyor", ["office:surveyor"], ["surveyors", "land surveyor", "quantity surveyor", "surveying"], PRO),
  e("notary", ["office:notary"], ["notaries", "notary public"], PRO),
  e("translator", ["office:translator"], ["translators", "translation service", "interpreter", "interpreters"], PRO),
  e("consultant", ["office:consulting"], ["consultants", "consulting firm", "consultancy", "business consultant", "management consultant"], PRO),
  e("recruiter", ["office:employment_agency"], ["recruiters", "recruitment agency", "employment agency", "staffing agency", "manpower agency"], PRO),
  e("tax advisor", ["office:tax_advisor"], ["tax advisors", "tax consultant", "tax filing"], FIN),
  e("bookkeeper", ["office:accountant"], ["bookkeepers", "bookkeeping"], FIN),
  e("auditor", ["office:accountant"], ["auditors", "audit firm", "chartered accountant"], FIN),
  e("stockbroker", ["office:financial"], ["stockbrokers", "share broker", "brokerage firm", "stock trading"], FIN),
  e("investment firm", ["office:financial"], ["investment company", "venture capital", "private equity", "asset management", "fund management"], FIN),
  e("immigration consultant", ["office:visa"], ["immigration consultants", "visa agency", "visa consultant", "migration agent"], PRO),
  e("education consultant", ["office:educational_institution", "office:consulting"], ["education consultancy", "study abroad consultant", "student consultancy"], EDU),
  e("hr consultant", ["office:consulting", "office:employment_agency"], ["human resources consultant", "hr consultancy", "hr agency"], PRO),
  e("data analyst", ["office:it"], ["data analysts", "data scientist", "data science", "analytics company"], PRO),
  e("ai company", ["office:it", "company:artificial_intelligence"], ["ai companies", "artificial intelligence company", "machine learning company"], PRO),
  e("web developer", ["office:it"], ["web developers", "website developer", "web development company"], PRO),
  e("app developer", ["office:it"], ["app developers", "mobile app developer", "app development company"], PRO),
  e("game developer", ["office:it", "company:video_game"], ["game developers", "game studio", "video game company"], PRO),
  e("cloud consultant", ["office:it"], ["cloud services", "cloud computing company", "devops"], PRO),
  e("network engineer", ["office:it", "office:telecommunication"], ["network engineers", "networking company", "network services"], PRO),
  e("graphic designer", ["office:graphic_design", "craft:graphic_designer"], ["graphic designers", "graphic design studio", "design studio"], PRO),
  e("interior designer", ["office:interior_design", "shop:interior_decoration"], ["interior designers", "interior design studio"], PRO),
  e("fashion designer", ["craft:fashion_designer", "shop:clothes"], ["fashion designers", "fashion studio", "designer boutique"], SHOP),
  e("video production", ["office:video", "craft:videographer"], ["video production company", "videographer", "film production", "film studio"], ["media_service"]),
  e("recording studio", ["amenity:studio", "office:music"], ["recording studios", "music studio", "music producer", "audio studio"], ["media_service"]),
  e("animation studio", ["office:animation", "office:it"], ["animation studios", "animation company", "3d animation"], ["media_service"]),
  e("publishing house", ["office:publisher"], ["publisher", "publishers", "book publisher", "publishing company"], ["media_service"]),
  e("radio station", ["office:broadcaster", "amenity:radio_station"], ["radio stations", "fm radio"], ["media_service", "radio_station"]),
  e("tv station", ["office:broadcaster"], ["television station", "tv channel", "television channel"], ["media_service", "television_station"]),
  e("public relations agency", ["office:public_relations", "office:advertising_agency"], ["pr agency", "public relations", "media agency"], PRO),
  e("market research", ["office:market_research"], ["market research company", "survey company", "research agency"], PRO),
  e("call centre", ["office:call_centre", "office:company"], ["call center", "call centres", "bpo company", "outsourcing company"], PRO),
  e("coworking space", ["office:coworking"], ["coworking", "co-working space", "shared office", "business centre", "business center"], PRO),
  e("property developer", ["office:property_developer", "office:estate_agent"], ["property developers", "real estate developer", "housing developer"], ["real_estate_service"]),
  e("home inspector", ["office:home_inspector", "office:surveyor"], ["home inspectors", "building inspector", "property inspector"], PRO),
  e("appraiser", ["office:appraiser", "office:estate_agent"], ["appraisers", "property valuation", "valuer"], PRO),
  e("structural engineer", ["office:engineer"], ["structural engineers", "structural engineering"], PRO),
  e("architectural firm", ["office:architect"], ["architecture firm", "architects office"], PRO),
  e("law firm", ["office:lawyer"], ["law firms", "advocate office", "legal firm"], ["legal_service"]),
  e("patent attorney", ["office:lawyer"], ["patent attorneys", "trademark attorney", "ip lawyer"], ["legal_service"]),
  e("insurance broker", ["office:insurance"], ["insurance brokers", "insurance agent", "insurance agency"], FIN),
  e("microfinance", ["office:financial", "amenity:bank"], ["microfinance institution", "micro finance", "cooperative bank", "credit union"], FIN),
  e("money transfer", ["amenity:money_transfer", "office:financial"], ["money transfer service", "remittance", "money exchange"], FIN),
  e("currency exchange", ["amenity:bureau_de_change"], ["currency exchange office", "money changer", "forex bureau"], FIN),
  e("cooperative", ["office:cooperative"], ["cooperatives", "sahakari", "cooperative society"], ["civic_organization"]),
  e("trade union", ["office:union", "office:association"], ["trade unions", "labour union", "labor union"], ["civic_organization"]),
  e("embassy", ["office:diplomatic", "amenity:embassy"], ["embassies", "consulate", "consulates", "diplomatic mission"], ["government_office"]),
  e("post office", ["amenity:post_office"], ["post offices", "postal service"], ["shipping_or_delivery_service"]),

  // ---- Retail shop types ------------------------------------------------
  e("alcohol shop", ["shop:alcohol"], ["liquor store", "wine shop", "alcohol store", "off licence"], FOODSHOP),
  e("beverage shop", ["shop:beverages"], ["beverage store", "drinks shop", "soft drink distributor"], FOODSHOP),
  e("cheese shop", ["shop:cheese"], ["cheese store", "fromagerie"], FOODSHOP),
  e("chocolate shop", ["shop:chocolate"], ["chocolate store", "chocolatier"], FOODSHOP),
  e("coffee retailer", ["shop:coffee"], ["coffee beans", "coffee roaster", "coffee roastery"], FOODSHOP),
  e("confectionery shop", ["shop:confectionery"], ["sweet shop", "candy shop", "mithai shop", "sweets shop"], FOODSHOP),
  e("deli", ["shop:deli", "shop:delicatessen"], ["delicatessen", "delis"], FOODSHOP),
  e("farm shop", ["shop:farm"], ["farm shops", "farm store", "farm stand"], FOODSHOP),
  e("ice cream shop", ["shop:ice_cream", "amenity:ice_cream"], ["ice cream parlour", "ice cream parlor", "gelato shop"], FOODSHOP),
  e("nuts shop", ["shop:nuts"], ["dry fruits shop", "nuts store", "dry fruit"], FOODSHOP),
  e("seafood shop", ["shop:seafood"], ["fish shop", "fish market", "seafood market", "fishmonger"], FOODSHOP),
  e("spice shop", ["shop:spices"], ["spice store", "spices shop", "masala shop"], FOODSHOP),
  e("tea shop", ["shop:tea"], ["tea store", "tea house shop", "tea seller"], FOODSHOP),
  e("organic shop", ["shop:organic", "shop:health_food"], ["organic store", "organic food shop", "health food shop", "health food store"], FOODSHOP),
  e("baby goods shop", ["shop:baby_goods"], ["baby shop", "baby store", "kids shop", "children clothing"], SHOP),
  e("bag shop", ["shop:bag"], ["bag store", "handbag shop", "luggage shop", "suitcase shop"], SHOP),
  e("fabric shop", ["shop:fabric"], ["fabric store", "cloth shop", "textile shop"], SHOP),
  e("shoe shop", ["shop:shoes"], ["shoe store", "footwear shop", "shoes shop"], SHOP),
  e("watch shop", ["shop:watches"], ["watch store", "wristwatch shop"], SHOP),
  e("antique shop", ["shop:antiques"], ["antique store", "antiques dealer", "vintage shop"], SHOP),
  e("art shop", ["shop:art"], ["art store", "art supplies shop", "art gallery shop"], SHOP),
  e("bicycle shop", ["shop:bicycle"], ["bicycle store", "bike shop", "cycle shop", "bicycle dealer"], SHOP),
  e("boat shop", ["shop:boat"], ["boat dealer", "marine shop", "boat store"], SHOP),
  e("camera shop", ["shop:camera"], ["camera store", "photography equipment"], SHOP),
  e("cosmetics shop", ["shop:cosmetics", "shop:perfumery"], ["cosmetics store", "makeup shop", "beauty products shop"], BEAUTY),
  e("curtain shop", ["shop:curtain", "shop:interior_decoration"], ["curtain store", "curtains shop"], SHOP),
  e("door shop", ["shop:doors"], ["door store", "doors shop"], BUILD),
  e("electrical supplies", ["shop:electrical"], ["electrical shop", "electrical store", "electrical goods"], SHOP),
  e("fireplace shop", ["shop:fireplace"], ["fireplace store", "stove shop"], SHOP),
  e("flooring shop", ["shop:flooring"], ["flooring store", "floor shop", "laminate flooring"], SHOP),
  e("garden centre", ["shop:garden_centre"], ["garden center", "plant nursery", "nursery plants", "garden shop"], SHOP),
  e("gift shop", ["shop:gift"], ["gift store", "souvenir shop", "gift items"], SHOP),
  e("hifi shop", ["shop:hifi"], ["hifi store", "audio shop", "speaker shop", "sound system shop"], SHOP),
  e("kitchen shop", ["shop:kitchen"], ["kitchen store", "kitchenware shop", "kitchen appliances"], SHOP),
  e("lighting shop", ["shop:lighting"], ["lighting store", "light shop", "lamp shop"], SHOP),
  e("medical supply shop", ["shop:medical_supply"], ["medical supply store", "surgical shop", "medical equipment shop"], HEALTH),
  e("motorcycle shop", ["shop:motorcycle"], ["motorcycle dealer", "motorbike shop", "bike showroom"], AUTO),
  e("outdoor shop", ["shop:outdoor"], ["outdoor store", "camping shop", "trekking shop", "hiking gear"], SHOP),
  e("paint shop", ["shop:paint"], ["paint store", "paints shop", "paint dealer"], SHOP),
  e("party supplies shop", ["shop:party"], ["party shop", "party store", "balloon shop"], SHOP),
  e("perfume shop", ["shop:perfumery"], ["perfume store", "perfumery", "fragrance shop"], BEAUTY),
  e("sewing shop", ["shop:sewing"], ["sewing supplies", "sewing machine shop"], SHOP),
  e("tobacco shop", ["shop:tobacco"], ["tobacco store", "cigarette shop", "cigar shop"], SHOP),
  e("vape shop", ["shop:e-cigarette"], ["vape store", "e-cigarette shop", "vaping shop"], SHOP),
  e("tyre shop", ["shop:tyres"], ["tyre store", "tire shop", "tire store", "tyre dealer"], AUTO),
  e("variety store", ["shop:variety_store"], ["variety shop", "discount store", "dollar store"], SHOP),
  e("second hand shop", ["shop:second_hand"], ["second hand store", "thrift shop", "used goods shop", "charity shop"], SHOP),
  e("pawnbroker", ["shop:pawnbroker"], ["pawn shop", "pawnbroker shop"], FIN),
  e("auction house", ["shop:auction", "amenity:auction_house"], ["auction houses", "auctioneer"], SHOP),
  e("building supplies", ["shop:building_materials", "shop:trade"], ["building materials shop", "construction materials", "cement shop", "brick supplier"], BUILD),
  e("timber shop", ["shop:timber", "shop:building_materials"], ["timber store", "wood supplier", "lumber shop", "plywood shop"], BUILD),
  e("plumbing supplies", ["shop:plumbing", "shop:trade"], ["plumbing shop", "sanitary shop", "bathroom fittings", "sanitary ware"], BUILD),
  e("tile shop", ["shop:tiles"], ["tile store", "tiles shop", "ceramic tiles"], BUILD),
  e("carpet shop", ["shop:carpet"], ["carpet store", "rug shop", "carpets shop"], SHOP),
  e("mattress shop", ["shop:bed"], ["mattress store", "bedding shop", "bed shop"], SHOP),
  e("appliance shop", ["shop:appliance", "shop:electronics"], ["home appliance shop", "appliance store", "electrical appliances"], SHOP),
  e("battery shop", ["shop:battery"], ["battery store", "battery dealer", "inverter shop"], SHOP),
  e("auto parts shop", ["shop:car_parts"], ["auto parts store", "car parts shop", "spare parts shop", "car accessories"], AUTO),
  e("truck dealer", ["shop:truck"], ["truck dealers", "truck showroom", "commercial vehicle dealer"], AUTO),
  e("tractor dealer", ["shop:tractor", "shop:agricultural_machinery"], ["tractor dealers", "agricultural machinery dealer", "farm machinery"], AGRI),
  e("machinery shop", ["shop:machinery", "shop:trade"], ["machinery store", "industrial machinery dealer", "machine shop"], MFG),
  e("tool shop", ["shop:tools", "shop:hardware"], ["tool store", "power tools shop", "tools shop"], SHOP),
  e("safety equipment shop", ["shop:safety_equipment", "shop:trade"], ["safety equipment", "ppe supplier", "safety gear shop"], SHOP),
  e("uniform shop", ["shop:uniform", "shop:clothes"], ["uniform store", "school uniform shop", "workwear shop"], SHOP),
  e("fishing shop", ["shop:fishing"], ["fishing store", "fishing tackle shop", "fishing gear"], SHOP),
  e("hunting shop", ["shop:hunting"], ["hunting store", "hunting gear shop"], SHOP),
  e("ski shop", ["shop:ski"], ["ski store", "ski rental shop"], SHOP),
  e("golf shop", ["shop:golf"], ["golf store", "golf equipment shop"], SHOP),
  e("video game shop", ["shop:video_games"], ["video game store", "gaming shop", "game shop"], SHOP),
  e("craft supplies shop", ["shop:craft", "shop:art"], ["craft shop", "craft supplies", "hobby shop"], SHOP),
  e("mobile accessories shop", ["shop:mobile_phone"], ["mobile accessories", "phone accessories shop", "mobile cover shop"], SHOP),
  e("gas shop", ["shop:gas"], ["gas cylinder shop", "lpg shop", "cooking gas shop"], SHOP),
  e("water shop", ["shop:water", "shop:beverages"], ["water jar shop", "drinking water supplier", "mineral water shop"], FOODSHOP),

  // ---- Food, hospitality, leisure --------------------------------------
  e("fast food", ["amenity:fast_food"], ["fast food restaurant", "burger shop", "fried chicken shop"], ["fast_food_restaurant"]),
  e("juice bar", ["amenity:juice_bar", "amenity:cafe"], ["juice shop", "smoothie bar", "juice centre", "juice center"], FOODSHOP),
  e("tea house", ["amenity:tea_house", "amenity:cafe"], ["tea houses", "chiya pasal", "tea stall"], FOODSHOP),
  e("nightclub", ["amenity:nightclub"], ["nightclubs", "dance club", "disco club"], ["nightlife_venue", "dance_club"]),
  e("casino", ["amenity:casino"], ["casinos", "gambling house"], ["nightlife_venue"]),
  e("motel", ["tourism:motel"], ["motels", "motor lodge"], ["hotel", "lodging"]),
  e("hostel", ["tourism:hostel"], ["hostels", "backpacker hostel", "youth hostel"], ["lodging"]),
  e("guest house", ["tourism:guest_house"], ["guest houses", "guesthouse", "bed and breakfast", "bnb", "homestay"], ["bed_and_breakfast", "lodging"]),
  e("resort", ["tourism:resort", "tourism:hotel"], ["resorts", "beach resort", "spa resort"], ["resort", "hotel"]),
  e("tour guide", ["office:guide", "tourism:information"], ["tour guides", "guide service", "trekking guide", "mountain guide"], ["travel_service"]),
  e("airline office", ["office:airline"], ["airline", "airlines", "air ticket office", "flight booking"], ["travel_service"]),
  e("bus company", ["office:bus", "amenity:bus_station"], ["bus operator", "bus service", "coach company", "bus booking"], ["taxi_or_ride_share_service"]),
  e("bike rental", ["amenity:bicycle_rental", "shop:rental"], ["bicycle rental", "bike hire", "cycle rental"], ["rental_service"]),
  e("boat rental", ["amenity:boat_rental", "leisure:marina"], ["boat hire", "boat tour", "boating service"], ["rental_service"]),
  e("equipment rental", ["shop:rental"], ["equipment hire", "tool rental", "machinery rental", "generator rental"], ["rental_service"]),
  e("wedding venue", ["amenity:events_venue"], ["wedding venues", "banquet hall", "party palace", "wedding hall", "marriage hall"], EVENT),
  e("conference centre", ["amenity:conference_centre"], ["conference center", "convention centre", "convention center", "exhibition centre"], EVENT),
  e("stadium", ["leisure:stadium"], ["stadiums", "sports stadium", "arena"], ["sport_or_recreation_club"]),
  e("bowling alley", ["leisure:bowling_alley"], ["bowling alleys", "bowling centre"], ["sport_or_recreation_club"]),
  e("escape room", ["leisure:escape_game"], ["escape rooms", "escape game"], ["sport_or_recreation_club"]),
  e("amusement park", ["tourism:theme_park"], ["amusement parks", "theme park", "water park", "fun park"], ["sport_or_recreation_club"]),
  e("zoo", ["tourism:zoo"], ["zoos", "animal park", "safari park"], ["museum"]),
  e("aquarium", ["tourism:aquarium"], ["aquariums", "fish aquarium centre"], ["museum"]),
  e("swimming pool", ["leisure:swimming_pool"], ["swimming pools", "swim centre", "swimming centre"], ["sport_or_fitness_facility"]),
  e("martial arts school", ["leisure:martial_arts", "leisure:sports_centre"], ["martial arts", "karate school", "taekwondo school", "boxing gym", "mma gym"], EDU),
  e("dance studio", ["amenity:dancing_school", "leisure:dance"], ["dance studios", "dance school", "dance class", "dance academy"], EDU),
  e("music school", ["amenity:music_school"], ["music schools", "music academy", "music class", "guitar class"], EDU),
  e("art school", ["amenity:arts_centre", "amenity:school"], ["art schools", "art academy", "drawing class", "painting class"], EDU),
  e("library", ["amenity:library"], ["libraries", "public library", "book library"], EDU),
  e("observatory", ["man_made:observatory"], ["observatories", "planetarium", "astronomy centre"], EDU),

  // ---- Education ---------------------------------------------------------
  e("kindergarten", ["amenity:kindergarten"], ["kindergartens", "preschool", "pre school", "montessori", "nursery school"], EDU),
  e("primary school", ["amenity:school"], ["primary schools", "elementary school"], EDU),
  e("high school", ["amenity:school"], ["high schools", "secondary school"], EDU),
  e("language school", ["amenity:language_school"], ["language schools", "language institute", "english language school", "ielts institute"], EDU),
  e("driving school", ["amenity:driving_school"], ["driving schools", "driving institute", "driving training"], EDU),
  e("tutoring centre", ["office:tutoring", "amenity:school"], ["tutoring center", "tuition centre", "tuition center", "coaching centre", "coaching center", "coaching institute"], EDU),
  e("coding bootcamp", ["amenity:school", "office:it"], ["coding school", "programming school", "computer institute", "it training institute"], EDU),
  e("vocational school", ["amenity:college", "amenity:school"], ["vocational training", "technical school", "polytechnic", "skill training centre"], EDU),
  e("culinary school", ["amenity:school", "amenity:college"], ["culinary institute", "cooking school", "chef training"], EDU),
  e("flight school", ["amenity:school", "aeroway:aerodrome"], ["flight schools", "aviation school", "pilot training"], EDU),
  e("exam preparation", ["office:tutoring", "amenity:school"], ["exam prep", "test preparation", "lok sewa preparation", "entrance preparation"], EDU),

  // ---- Transport, logistics, industry, agriculture, energy -------------
  e("trucking company", ["office:transport", "office:logistics"], ["trucking", "transport company", "truck transport", "goods transport"], ["b2b_transportation_and_storage_service"]),
  e("freight forwarder", ["office:logistics"], ["freight forwarders", "freight forwarding", "customs broker", "clearing agent"], ["shipping_or_delivery_service"]),
  e("warehouse", ["building:warehouse", "industrial:warehouse"], ["warehouses", "godown", "storage warehouse"], ["storage_facility"]),
  e("storage facility", ["amenity:storage_rental", "building:warehouse"], ["storage unit", "self storage", "storage rental"], ["storage_facility"]),
  e("moving company", ["office:moving_company"], ["moving companies", "movers and packers", "relocation service", "house shifting"], ["shipping_or_delivery_service"]),
  e("delivery service", ["office:courier", "office:logistics"], ["delivery company", "parcel delivery", "food delivery company"], ["shipping_or_delivery_service"]),
  e("shipping company", ["office:shipping", "office:logistics"], ["shipping companies", "cargo company", "sea freight"], ["shipping_or_delivery_service"]),
  e("port", ["industrial:port"], ["ports", "harbour", "harbor", "seaport"], ["b2b_transportation_and_storage_service"]),
  e("aerospace company", ["company:aerospace", "office:company"], ["aerospace companies", "aviation company", "aircraft manufacturer"], MFG),
  e("automotive manufacturer", ["industrial:automotive", "man_made:works"], ["car manufacturer", "automobile factory", "vehicle manufacturer"], MFG),
  e("electronics manufacturer", ["industrial:electronics", "man_made:works"], ["electronics factory", "electronics manufacturing"], MFG),
  e("food manufacturer", ["industrial:food", "man_made:works"], ["food factory", "food processing plant", "food industry"], MFG),
  e("beverage manufacturer", ["industrial:beverage", "man_made:works"], ["beverage factory", "drinks factory", "soft drink factory"], MFG),
  e("distillery", ["craft:distillery", "industrial:distillery"], ["distilleries", "liquor factory", "spirits distillery"], MFG),
  e("winery", ["craft:winery", "industrial:winery"], ["wineries", "wine factory", "vineyard winery"], MFG),
  e("dairy plant", ["industrial:dairy", "man_made:works"], ["dairy factory", "milk processing plant", "dairy industry"], MFG),
  e("meat processing", ["industrial:meat", "man_made:works"], ["meat processing plant", "slaughterhouse", "meat factory"], MFG),
  e("flour mill", ["industrial:mill", "man_made:works"], ["flour mills", "rice mill", "grain mill", "oil mill"], MFG),
  e("sugar factory", ["industrial:sugar", "man_made:works"], ["sugar mill", "sugar industry"], MFG),
  e("cement factory", ["industrial:cement", "man_made:works"], ["cement plant", "cement industry", "cement manufacturer"], MFG),
  e("brick factory", ["industrial:brickworks", "man_made:works"], ["brick kiln", "brick industry", "brick manufacturer"], MFG),
  e("glass factory", ["industrial:glass", "man_made:works"], ["glass plant", "glass manufacturer", "glass industry"], MFG),
  e("paper mill", ["industrial:paper", "man_made:works"], ["paper factory", "paper industry", "pulp mill"], MFG),
  e("sawmill", ["industrial:sawmill", "man_made:sawmill"], ["sawmills", "wood processing", "timber mill"], MFG),
  e("furniture manufacturer", ["industrial:furniture", "craft:carpenter"], ["furniture factory", "furniture industry", "furniture maker"], MFG),
  e("plastic manufacturer", ["industrial:plastic", "man_made:works"], ["plastic factory", "plastic industry", "plastic products"], MFG),
  e("tyre manufacturer", ["industrial:tyre", "man_made:works"], ["tyre factory", "tire manufacturer", "rubber factory"], MFG),
  e("paint manufacturer", ["industrial:paint", "man_made:works"], ["paint factory", "paint industry"], MFG),
  e("cosmetics manufacturer", ["industrial:cosmetics", "man_made:works"], ["cosmetics factory", "soap factory", "detergent factory"], MFG),
  e("fertilizer company", ["industrial:fertilizer", "office:agricultural"], ["fertilizer factory", "fertiliser company", "fertilizer dealer"], AGRI),
  e("seed company", ["office:agricultural", "shop:agrarian"], ["seed supplier", "seeds company", "seed shop"], AGRI),
  e("feed mill", ["industrial:feed", "man_made:works"], ["feed factory", "poultry feed", "animal feed company"], AGRI),
  e("poultry farm", ["landuse:farmyard", "industrial:poultry"], ["poultry farms", "chicken farm", "egg farm", "hatchery"], AGRI),
  e("dairy farm", ["landuse:farmyard", "industrial:dairy"], ["dairy farms", "cow farm", "milk farm"], AGRI),
  e("fish farm", ["landuse:aquaculture", "industrial:aquaculture"], ["fish farms", "aquaculture", "fish hatchery"], AGRI),
  e("greenhouse", ["building:greenhouse", "landuse:greenhouse_horticulture"], ["greenhouses", "polyhouse", "greenhouse farm"], AGRI),
  e("orchard", ["landuse:orchard"], ["orchards", "fruit farm", "fruit orchard"], AGRI),
  e("vineyard", ["landuse:vineyard"], ["vineyards", "grape farm"], AGRI),
  e("tea estate", ["landuse:plantation", "industrial:tea"], ["tea garden", "tea plantation", "tea factory"], AGRI),
  e("coffee estate", ["landuse:plantation", "industrial:coffee"], ["coffee plantation", "coffee farm", "coffee processing"], AGRI),
  e("mining company", ["industrial:mine", "office:mining"], ["mining companies", "mine operator", "mineral company"], MFG),
  e("quarry", ["landuse:quarry"], ["quarries", "stone quarry", "aggregate quarry", "crusher plant"], MFG),
  e("oil company", ["office:oil", "industrial:oil"], ["oil companies", "petroleum company", "oil refinery"], ["b2b_energy_and_utility_service"]),
  e("gas company", ["office:gas", "industrial:gas"], ["gas companies", "lpg company", "natural gas company"], ["b2b_energy_and_utility_service"]),
  e("wind energy company", ["office:energy_supplier", "power:plant"], ["wind farm", "wind power company"], ["b2b_energy_and_utility_service"]),
  e("hydropower company", ["power:plant", "office:energy_supplier"], ["hydropower", "hydroelectric plant", "hydro power company"], ["b2b_energy_and_utility_service"]),
  e("power plant", ["power:plant"], ["power plants", "electricity generation plant", "thermal power plant"], ["electric_utility_provider"]),
  e("water utility", ["office:water_utility", "man_made:water_works"], ["water supply company", "water board", "drinking water company"], ["public_utility"]),
  e("waste management", ["office:waste_management", "amenity:waste_disposal"], ["waste management company", "garbage collection", "waste disposal company"], ["public_utility"]),
  e("recycling plant", ["industrial:recycling", "amenity:recycling"], ["recycling company", "recycling centre", "recycling center", "scrap dealer", "scrap yard"], MFG),
  e("landfill", ["landuse:landfill"], ["landfills", "dumping site"], ["public_utility"]),

  // ---- Personal, community, automotive services -------------------------
  e("nail salon", ["shop:beauty"], ["nail salons", "nail studio", "manicure pedicure"], BEAUTY),
  e("makeup artist", ["shop:beauty", "craft:makeup_artist"], ["makeup artists", "bridal makeup", "makeup studio"], BEAUTY),
  e("wedding photographer", ["shop:photo", "craft:photographer"], ["wedding photographers", "wedding photography", "event photographer"], ["media_service"]),
  e("funeral home", ["amenity:funeral_hall", "shop:funeral_directors"], ["funeral homes", "funeral director", "funeral service"], PRO),
  e("crematorium", ["amenity:crematorium"], ["crematoriums", "cremation centre"], PRO),
  e("cemetery", ["landuse:cemetery"], ["cemeteries", "graveyard"], ["civic_organization"]),
  e("place of worship", ["amenity:place_of_worship"], ["church", "mosque", "temple", "monastery", "gurdwara", "synagogue"], ["civic_organization"]),
  e("charity", ["office:charity", "office:ngo"], ["charities", "charitable organisation", "charitable organization", "foundation"], ["civic_organization", "social_or_community_service"]),
  e("car wash", ["amenity:car_wash"], ["car washes", "car washing", "auto detailing", "car detailing"], AUTO),
  e("parking facility", ["amenity:parking"], ["parking lot", "car parking", "parking garage"], AUTO),
  e("pet groomer", ["shop:pet_grooming"], ["pet groomers", "dog grooming", "pet grooming salon"], ["animal_or_pet_service"]),
  e("pet boarding", ["amenity:animal_boarding"], ["pet boarding service", "dog boarding", "pet hotel", "kennel"], ["animal_or_pet_service"]),
  e("dog trainer", ["office:dog_training", "amenity:animal_training"], ["dog trainers", "dog training school", "pet training"], ["animal_or_pet_service"]),
  e("animal shelter", ["amenity:animal_shelter"], ["animal shelters", "dog shelter", "animal rescue"], ["animal_or_pet_service"]),
  e("riding school", ["leisure:horse_riding"], ["riding schools", "horse stable", "equestrian centre", "horse riding"], ["sport_or_recreation_club"]),
  e("driving instructor", ["amenity:driving_school"], ["driving instructors", "driving teacher"], EDU),
  e("makeup school", ["amenity:school", "shop:beauty"], ["makeup academy", "beauty school", "beauty training institute"], EDU),
  e("fashion boutique", ["shop:clothes", "shop:fashion"], ["boutique", "fashion store", "designer store"], ["fashion_and_apparel_store"]),
  e("bridal shop", ["shop:wedding", "shop:clothes"], ["bridal store", "wedding dress shop", "bridal boutique"], ["fashion_and_apparel_store"]),
  e("sports academy", ["leisure:sports_centre", "amenity:school"], ["sports academies", "football academy", "cricket academy", "sports training"], EDU),
  e("coaching institute", ["amenity:school", "office:tutoring"], ["coaching institutes", "training institute", "institute"], EDU),
];

export const TAXONOMY_BY_NAME = new Map(TAXONOMY.map((t) => [t.name, t]));

/** alias (lowercase) -> canonical name, for normalizeNiche merging. */
export const TAXONOMY_ALIASES: Record<string, string> = {};
for (const t of TAXONOMY) {
  TAXONOMY_ALIASES[t.name] = t.name;
  for (const a of t.aliases) {
    const key = a.toLowerCase().trim();
    if (key && !(key in TAXONOMY_ALIASES)) TAXONOMY_ALIASES[key] = t.name;
  }
}

export function taxonomyTags(name: string): [string, string][] {
  return TAXONOMY_BY_NAME.get(name)?.tags ?? [];
}
export function taxonomyTerms(name: string): string[] {
  return TAXONOMY_BY_NAME.get(name)?.terms ?? [];
}
export function taxonomyCategories(name: string): string[] {
  return TAXONOMY_BY_NAME.get(name)?.categories ?? [];
}
export function isTaxonomyNiche(name: string): boolean {
  return TAXONOMY_BY_NAME.has(name);
}

// ---- Free-text fallback for occupations not in the taxonomy ------------
// Business tag keys an occupation can hide under in OSM.
export const BUSINESS_TAG_KEYS = [
  "shop", "office", "craft", "amenity", "healthcare", "leisure",
  "tourism", "industrial", "man_made", "company", "club",
  "social_facility", "emergency",
  // Taxonomy entries tagged only with these (warehouse, farm, orchard,
  // quarry, power plant...) were dropped by the business-only filter.
  "building", "landuse", "power", "aeroway",
] as const;

const PHRASE_STOP = new Set([
  "the", "a", "an", "and", "of", "for", "in", "near", "me", "best",
  "top", "good", "local", "find", "list", "show", "service", "services",
  "company", "companies", "business", "businesses", "shop", "shops",
  "store", "stores", "agency", "centre", "center", "studio", "firm",
]);

function singular(word: string): string {
  if (word.endsWith("ies") && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith("sses")) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

/** Sanitize a typed occupation phrase to [a-z0-9 ] — safe to embed in
 * Overpass QL / regex (no QL injection from user text). */
export function sanitizePhrase(raw: string): string {
  return (raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

/** Candidate OSM tag values derived from a free-text occupation:
 * "basket makers" -> ["basket_maker", "basket", "maker"];
 * "underwater basket weaving" -> full + suffix phrases + head word. */
export function candidateTagValues(raw: string): string[] {
  const words = sanitizePhrase(raw)
    .split(" ")
    .filter((w) => w.length >= 3 && !PHRASE_STOP.has(w))
    .map(singular);
  if (!words.length) return [];
  const values = new Set<string>();
  values.add(words.join("_"));
  if (words.length > 1) values.add(words.slice(1).join("_"));
  if (words.length > 2) values.add(words.slice(2).join("_"));
  values.add(words[words.length - 1]);
  if (words.length > 1) values.add(words[0]);
  return [...values].filter((v) => v.length >= 3).slice(0, 5);
}

export type OsmScope =
  | { kind: "around"; meters: number; lat: number; lon: number }
  | { kind: "area" };

function scopeSuffix(scope: OsmScope, metersOverride?: number): string {
  return scope.kind === "area"
    ? "(area.a)"
    : `(around:${metersOverride ?? scope.meters},${scope.lat},${scope.lon})`;
}

/** Overpass clauses for an occupation with NO taxonomy entry: tag-value
 * regex across every business key + name/operator/brand regex at a
 * smaller radius (name regex is the expensive scan in dense cities). */
export function freeTextOsmClauses(raw: string, scope: OsmScope): string[] {
  const values = candidateTagValues(raw);
  if (!values.length) return [];
  const valueRe = `^(${values.join("|")})$`;
  const clauses = BUSINESS_TAG_KEYS.map(
    (k) => `nwr["${k}"~"${valueRe}",i]${scopeSuffix(scope)};`,
  );
  const words = sanitizePhrase(raw)
    .split(" ")
    .filter((w) => w.length >= 3 && !PHRASE_STOP.has(w))
    .map(singular);
  const nameRe = [...new Set([words.join(" "), ...words])].filter(Boolean).join("|");
  if (nameRe) {
    const nameScope = scope.kind === "around" ? Math.min(scope.meters, 10000) : undefined;
    for (const key of ["name", "operator", "brand"]) {
      clauses.push(`nwr["${key}"~"${nameRe}",i]${scopeSuffix(scope, nameScope)};`);
    }
  }
  return clauses;
}

/** Clauses for a resolved niche: precise taxonomy/existing tags when
 * known (plus a small-radius name clause for taxonomy niches, whose
 * businesses are often tagged office=company with the trade in the
 * name), otherwise the free-text fallback. */
export function osmClausesForNiche(
  niche: string,
  tags: [string, string][],
  terms: string[],
  scope: OsmScope,
): string[] {
  if (!tags.length) return freeTextOsmClauses(niche, scope);
  const clauses = tags.map(([k, v]) =>
    v === "*" ? `nwr["${k}"]${scopeSuffix(scope)};` : `nwr["${k}"="${v}"]${scopeSuffix(scope)};`,
  );
  if (scope.kind === "around" && isTaxonomyNiche(niche)) {
    const nameTerms = [...new Set(terms.map(sanitizePhrase).filter((t) => t.length >= 3))]
      .slice(0, 4)
      .join("|");
    if (nameTerms) {
      clauses.push(
        `nwr["name"~"${nameTerms}",i]${scopeSuffix(scope, Math.min(scope.meters, 5000))};`,
      );
    }
  }
  return clauses;
}
