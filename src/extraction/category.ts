import type { Market } from "../rates";

// Use breadcrumb hierarchy first. Do not assign a blanket commission to ambiguous items.
export function feeCategory(breadcrumb: string, market: Market = "US") {
  const b = breadcrumb.toLowerCase().replace(/\s+/g, " ").trim();
  const top = b.split(/[›>»/]/)[0].trim();
  if (!top) return "";
  if (market !== "US") return euFeeCategory(b, top);
  if (
    /veterinary diets?|gift cards?|refurbished|amazon renewed|lawn mowers|snow blowers|amazon device accessories|tires & wheels/.test(
      b,
    )
  )
    return "";
  if (
    /^(beauty|health & household|health & personal care|personal care|美容|美妆|个护)/.test(
      top,
    )
  )
    return "美容健康";
  // The common department header alone includes shoes and jewelry. Only inspect
  // specific branches, including sports and baby apparel outside that department.
  const path = b
    .split(/[›>»/]/)
    .map((v) => v.trim())
    .slice(1)
    .join(" › ");
  const fashion =
    /^(clothing|apparel|fashion|服饰|服装|鞋靴|luggage|jewelry|watches|shoes|handbags|amazon fashion)/.test(
      top,
    );
  const related = /^(sports & outdoors|baby|母婴|运动|体育)/.test(top);
  if (fashion || related) {
    const branch = /^(jewelry|watches|luggage|shoes|handbags|鞋靴)$/.test(top)
      ? top
      : path || top;
    if (!path && /clothing.*shoes|服装.*鞋/.test(top)) return "";
    if (
      /\b(?:shoe|watch|jewelry) (?:organizers?|box(?:es)?|cases?|racks?|storage)\b/.test(
        b,
      )
    )
      return "";
    if (fashion && /\bwatch (?:bands?|straps?|parts?|tools?)\b/.test(b))
      return "";
    if (
      related &&
      /\b(?:life jackets|life vests|weighted vests|weight vests|swim vests|hydration vests)\b/.test(
        branch,
      )
    )
      return /^(baby|母婴)/.test(top) ? "母婴" : "运动户外";
    if (/\b(socks|hosiery)\b|长筒袜|短袜/.test(branch)) return "服装配饰";
    if (
      fashion &&
      /\b(?:watches|wristwatches|pocket watches)\b|腕表|手表/.test(branch)
    )
      return "钟表";
    if (
      fashion &&
      /\b(?:jewelry|earrings|necklaces|pendants|bracelets|rings|anklets|brooches)\b|珠宝|耳环|项链/.test(
        branch,
      )
    )
      return "珠宝";
    if (
      (fashion && /\bpumps\b/.test(branch)) ||
      /\b(shoes|footwear|boots|sandals|sneakers|slippers|loafers|clogs|moccasins|oxfords|flip flops)\b|鞋靴|运动鞋|凉鞋|拖鞋/.test(
        branch,
      )
    )
      return "鞋靴";
    if (
      fashion &&
      /\b(?:handbags|luggage|backpacks|suitcases|crossbody bags|tote bags|shoulder bags|duffel bags|satchels|messenger bags|purses)\b|箱包|手提包|背包/.test(
        branch,
      )
    )
      return "箱包";
    if (
      /\b(clothing|apparel|shirts|t-shirts|jackets|dresses|leggings|jeans|blouses|sweaters|hoodies|shorts|pants|activewear|bodysuits|swimwear|underwear|sleepwear|pajamas|skirts|sweatshirts|bras|tank tops|coats|jumpsuits|rompers|camisoles|blazers|suits|tights|outerwear|polo shirts|beanies|baseball caps|scarves|mittens|tunics|vests|hosiery|cardigans|raincoats|tankinis)\b|服装|连衣裙|上衣|运动服/.test(
        branch,
      )
    )
      return "服装配饰";
    if (/^(clothing|apparel|服装)$/.test(top)) return "服装配饰";
    if (fashion) return "";
  }
  if (/^(baby|母婴)/.test(top)) return "母婴";
  if (/^(grocery|食品)/.test(top)) return "食品";
  if (/^(automotive|powersports|汽车)/.test(top)) return "汽车动力";
  if (/^(musical instruments|乐器)/.test(top)) return "乐器影音";
  if (/^(pet supplies|宠物)/.test(top)) return "宠物普通";
  if (/^(toys & games|玩具)/.test(top)) return "玩具游戏";
  if (/furniture|office chairs|desks|家具/.test(b)) return "家具";
  if (/^(home & kitchen|kitchen & dining|家居|厨具)/.test(top))
    return "家居厨房";
  if (/^(tools & home improvement|工具)/.test(top)) return "工具家装";
  if (/^(office products|办公)/.test(top)) return "办公用品";
  if (/^(industrial & scientific|工业)/.test(top)) return "工业科学";
  if (/^(sports & outdoors|运动|体育)/.test(top)) return "运动户外";
  if (/^(patio, lawn & garden|garden & outdoor|庭院)/.test(top))
    return "庭院花园";
  if (/^(electronics|computers|cell phones|电子|电脑)/.test(top)) {
    if (
      /cables|adapters|phone cases|cases & covers|screen protectors|chargers|electronic accessories|computer accessories|配件|线缆/.test(
        b,
      )
    )
      return "电子配件";
    if (
      /internal hard drives|solid state drives|laptops|desktops|computer components|笔记本电脑/.test(
        b,
      )
    )
      return "电脑";
    if (/headphones|earbuds|televisions|speakers|digital cameras|耳机/.test(b))
      return "消费电子";
  }
  return "";
}

// BSR subcategories are siblings, not one long path. A broad department by
// itself cannot distinguish, for example, jewelry from apparel.
export function resolveCategory(
  navigation: string,
  ranks: string[] = [],
  market: Market = "US",
) {
  const nav = feeCategory(navigation, market);
  const [department, ...leaves] = ranks;
  const ranked = new Set<string>();
  if (department) {
    for (const leaf of leaves) {
      const cat = feeCategory(department + " › " + leaf, market);
      if (cat) ranked.add(cat);
    }
    if (!ranked.size && !leaves.length) {
      const cat = feeCategory(department, market);
      if (cat) ranked.add(cat);
    }
    // EU/UK BSR omits intermediate breadcrumbs under the combined Home & Kitchen
    // umbrella (e.g. "Home & Kitchen › Spatulas"). When the full navigation path
    // already identifies Kitchen, Home Textiles, or Furniture, do not let a
    // generic Home fallback from that same umbrella trigger a false conflict.
    if (
      market !== "US" &&
      /^(?:küche, haushalt & wohnen|home & kitchen|kitchen & home)$/i.test(
        department.trim(),
      ) &&
      (nav === "厨房用品" || nav === "家居织物" || nav === "家具") &&
      ranked.size === 1 &&
      ranked.has("家居用品")
    ) {
      ranked.clear();
    }
  }
  const choices = [...new Set([nav, ...ranked].filter(Boolean))];
  const conflict = choices.length > 1;
  const automatic = choices.length === 1 ? choices[0] : "";
  return { nav, ranked: [...ranked], conflict, automatic };
}

function euFeeCategory(b: string, top: string) {
  if (
    /veterinary diets?|gift cards?|geschenkgutscheine|refurbished|amazon renewed|amazon device accessories|amazon geräte-zubehör|tires & wheels|tyres & wheels|reifen & felgen/.test(
      b,
    )
  )
    return "";
  if (
    /\b(?:vitamins?|minerals?|supplements?|sports nutrition)\b|vitamine|mineralstoffe|nahrungsergänzung|sportnahrung/.test(
      b,
    )
  )
    return "营养保健";
  if (
    /^(beauty|drogerie|kosmetik|health & personal care|health & household|personal care|gesundheit|美容|美妆|个护)/.test(
      top,
    )
  )
    return "美容健康";
  const path = b
    .split(/[›>»/]/)
    .map((v) => v.trim())
    .slice(1)
    .join(" › ");
  const fashion =
    /^(mode|fashion|bekleidung|clothing|apparel|schuhe|shoes|handbags|koffer|luggage|schmuck|jewellery|jewelry|uhren|watches|amazon fashion|服饰|服装|鞋靴)/.test(
      top,
    );
  const related = /^(sport & freizeit|sports & outdoors|baby|母婴|运动)/.test(
    top,
  );
  if (fashion || related) {
    const branch =
      /^(schmuck|jewellery|jewelry|uhren|watches|koffer|luggage|schuhe|shoes|handbags|鞋靴)/.test(
        top,
      )
        ? top + (path ? " › " + path : "")
        : path || top;
    if (!path && /clothing.*shoes|mode|fashion|schuhe & handtaschen/.test(top))
      return "";
    if (
      /\b(?:shoe|watch|jewelry|jewellery) (?:organizers?|organisers?|box(?:es)?|cases?|racks?|storage)\b|schuhregal|schmuckkasten|uhrenbox/.test(
        b,
      )
    )
      return "";
    if (
      fashion &&
      /\bwatch (?:bands?|straps?|parts?|tools?)\b|uhrenarmband/.test(b)
    )
      return "";
    if (
      related &&
      /\b(?:life jackets|life vests|weighted vests|swim vests|hydration vests)\b|schwimmweste|rettungsweste/.test(
        branch,
      )
    )
      return /^(baby|母婴)/.test(top) ? "母婴" : "运动户外";
    if (/\b(socks|hosiery)\b|socken|strümpfe|长筒袜|短袜/.test(branch))
      return "服装配饰";
    if (
      fashion &&
      /\b(?:watches|wristwatches|pocket watches)\b|uhren|armbanduhr|腕表|手表/.test(
        branch,
      )
    )
      return "钟表";
    if (
      fashion &&
      /\b(?:jewellery|jewelry|earrings|necklaces|pendants|bracelets|rings|anklets|brooches)\b|schmuck|ohrringe|halskette|armband|ringe|珠宝|耳环|项链/.test(
        branch,
      )
    )
      return "珠宝";
    if (
      (fashion && /\bpumps\b/.test(branch)) ||
      /\b(shoes|footwear|boots|sandals|trainers|sneakers|slippers|loafers|clogs|moccasins|oxfords|flip flops)\b|schuhe|stiefel|stiefeletten|sandalen|sneaker|hausschuhe|鞋靴|运动鞋|凉鞋|拖鞋/.test(
        branch,
      )
    )
      return "鞋靴";
    if (
      fashion &&
      /\b(?:handbags|luggage|backpacks|suitcases|crossbody bags|tote bags|shoulder bags|duffel bags|satchels|messenger bags|purses|wallets)\b|koffer|rucksäcke|rucksack|handtaschen|taschen|reisetaschen|geldbeutel|箱包|手提包|背包/.test(
        branch,
      )
    )
      return "箱包";
    if (
      /\b(clothing|apparel|shirts|t-shirts|jackets|dresses|leggings|jeans|blouses|sweaters|jumpers|hoodies|shorts|pants|trousers|activewear|bodysuits|swimwear|underwear|sleepwear|pyjamas|pajamas|skirts|sweatshirts|bras|tank tops|coats|jumpsuits|rompers|blazers|suits|tights|outerwear|beanies|caps|scarves|mittens|vests|cardigans|raincoats)\b|bekleidung|kleidung|hemden|jacken|kleider|hosen|pullover|unterwäsche|sportbekleidung|bademode|mäntel|röcke|blusen|mützen|schals|服装|连衣裙|上衣|运动服/.test(
        branch,
      )
    )
      return "服装配饰";
    if (/^(bekleidung|clothing|apparel|服装)$/.test(top)) return "服装配饰";
    if (fashion) return "";
  }
  if (/^(baby|babypflege|母婴)/.test(top)) return "母婴";
  if (/^(lebensmittel|getränke|grocery|食品)/.test(top)) return "食品";
  if (/^(auto & motorrad|automotive|car & motorbike|powersports|汽车)/.test(top))
    return "汽车动力";
  if (/^(musikinstrumente|musical instruments|乐器)/.test(top))
    return "乐器影音";
  if (/^(haustier|tierbedarf|pet supplies|宠物)/.test(top)) {
    if (
      /\b(?:food|treats|snacks|nutrition|clothing|apparel|coats|jackets|sweaters)\b|futter|leckerli|nahrung|bekleidung|kleidung|hundemantel/.test(
        b,
      )
    )
      return "宠物食品服饰";
    return "宠物普通";
  }
  if (/^(spielzeug|toys & games|玩具)/.test(top)) return "玩具游戏";
  if (/^(bücher|books|图书)/.test(top)) return "图书";
  if (/^(elektro-großgeräte|large appliances|大家电)/.test(top))
    return "大家电";
  if (
    /\b(?:furniture|office chairs|desks|sofas|wardrobes|bookcases)\b|möbel|bürostühle|schreibtische|kleiderschrank|家具/.test(
      b,
    )
  )
    return "家具";
  if (
    /^(küche, haushalt & wohnen|home & kitchen|kitchen & home|kitchen & dining|haushalt|wohnen|küche|家居|厨具)/.test(
      top,
    )
  ) {
    const sub = b
      .split(/[›>»/]/)
      .map((v) => v.trim())
      .slice(1)
      .join(" › ");
    if (
      /\b(?:bedding|towels|curtains|duvet|blankets|rugs|linens|throws|pillows|cushions|bed sheets|tablecloth)\b|bettwäsche|handtücher|gardinen|vorhänge|kissen|decke|decken|teppich|tischwäsche|textilien/.test(
        sub || b,
      )
    )
      return "家居织物";
    if (
      /^(kitchen & dining|küche|厨具)$/.test(top) ||
      /\b(?:kitchen|kitchenware|cookware|bakeware|tableware|cutlery|dining|coffee|tea|mugs|pots|pans|knives|utensils|food storage|spatulas?|turners?|whisks?|ladles?|tongs|peelers?|graters?|colanders?|strainers?|sieves?|chopping boards?|cutting boards?|measuring cups?|mixing bowls?|rolling pins?|can openers?|bottle openers?|kettles?|toasters?|blenders?|air fryers?|food processors?|microwaves?|thermos|flasks?|water bottles?|lunch boxes?|baking|roasting)\b|kochen|backen|geschirr|besteck|töpfe|pfannen|kaffee|tee|trinkgefäße|küchenhelfer|küchenutensilien|pfannenwender|teigschaber|schneebesen|schneidebrett|siebe|reiben?|dosenöffner|korkenzieher|wasserkocher|heißluftfritteuse|backformen|vorratsdosen|trinkflaschen|brotdosen/.test(
        sub,
      )
    )
      return "厨房用品";
    if (!sub && /^(küche, haushalt & wohnen|home & kitchen|kitchen & home)$/.test(top))
      return "";
    return "家居用品";
  }
  if (
    /^(baumarkt|diy & tools|tools & home improvement|werkzeug|工具)/.test(top)
  )
    return "工具家装";
  if (
    /^(bürobedarf|schreibwaren|stationery & office supplies|office products|办公)/.test(
      top,
    )
  )
    return "办公用品";
  if (
    /^(gewerbe, industrie & wissenschaft|business, industry & science|industrial & scientific|工业)/.test(
      top,
    )
  )
    return "工业科学";
  if (/^(sport & freizeit|sports & outdoors|运动|体育)/.test(top))
    return "运动户外";
  if (/^(garten|garden|patio, lawn & garden|庭院)/.test(top)) return "庭院花园";
  if (
    /^(elektronik & foto|electronics & photo|computer & zubehör|computers & accessories|handys|electronics|computers|cell phones|电子|电脑)/.test(
      top,
    )
  ) {
    const sub = b
      .split(/[›>»/]/)
      .map((v) => v.trim())
      .slice(1)
      .join(" › ");
    if (
      /\b(?:cables|adapters|phone cases|cases & covers|screen protectors|chargers|accessories)\b|kabel|adapter|hüllen|schutzhüllen|displayschutz|ladegerät|zubehör|配件|线缆/.test(
        sub,
      )
    )
      return "电子配件";
    if (
      /\b(?:internal hard drives|solid state drives|laptops|desktops|computer components|monitors|tablets|printers)\b|notebooks|festplatten|ssd|pc-komponenten|monitore|drucker|笔记本电脑/.test(
        sub || b,
      )
    )
      return "电脑";
    if (
      /\b(?:headphones|earbuds|televisions|speakers|digital cameras|cameras)\b|kopfhörer|lautsprecher|kameras|fernseher|耳机/.test(
        sub || b,
      )
    )
      return "消费电子";
  }
  return "";
}
