// ============================================================================
// main/missions/travelGuides.ts — Classic + Kunark Druid/Wizard port & overland guides.
// ============================================================================

export interface ZoneRouteGuide {
  aliases: readonly string[]
  canonical: string
  druidPort?: { spell: string; landZone: string; legs: readonly string[] }
  wizardPort?: { spell: string; landZone: string; legs: readonly string[] }
  overlandLegs: readonly string[]
}

export const ZONE_ROUTE_GUIDES: readonly ZoneRouteGuide[] = [
  {
    aliases: ['mines of nurga', 'the mines of nurga', 'nurga'],
    canonical: 'Mines of Nurga',
    druidPort: {
      spell: 'Ring of the Combines',
      landZone: 'The Dreadlands',
      legs: [
        'Cast Ring of the Combines (Druid) to port to The Dreadlands spires.',
        'Run west from Dreadlands spires to the Frontier Mountains zone line.',
        'From Frontier Mountains, head southwest past the Giant Fort into Mines of Nurga.'
      ]
    },
    wizardPort: {
      spell: 'Combine Portal / Dreadlands Gate',
      landZone: 'The Dreadlands',
      legs: [
        'Cast Combine Portal / Dreadlands Gate (Wizard) to The Dreadlands spires.',
        'Run west from Dreadlands spires to the Frontier Mountains zone line.',
        'From Frontier Mountains, head southwest past the Giant Fort into Mines of Nurga.'
      ]
    },
    overlandLegs: [
      'Travel to Kunark (boat from Butcherblock Mountains to Timorous Deep -> The Overthere, or ask for a Dreadlands port).',
      'From The Overthere, run west into Warsliks Woods -> south to Frontier Mountains (or Dreadlands -> west to Frontier Mountains).',
      'From Frontier Mountains, head southwest past the Giant Fort into Mines of Nurga.'
    ]
  },
  {
    aliases: ['temple of droga', 'droga'],
    canonical: 'Temple of Droga',
    druidPort: {
      spell: 'Ring of the Combines',
      landZone: 'The Dreadlands',
      legs: [
        'Cast Ring of the Combines (Druid) to The Dreadlands spires.',
        'Run west into Frontier Mountains, then south-southwest to Temple of Droga (or enter via Mines of Nurga back tunnel).'
      ]
    },
    wizardPort: {
      spell: 'Combine Portal / Dreadlands Gate',
      landZone: 'The Dreadlands',
      legs: [
        'Cast Combine Portal / Dreadlands Gate (Wizard) to The Dreadlands spires.',
        'Run west into Frontier Mountains, then south-southwest to Temple of Droga.'
      ]
    },
    overlandLegs: [
      'Travel to Frontier Mountains on Kunark (via Dreadlands or Overthere -> Warsliks Woods).',
      'Run south-southwest across Frontier Mountains to the Temple of Droga entrance.'
    ]
  },
  {
    aliases: ['old sebilis', 'the ruins of sebilis', 'ruins of sebilis', 'sebilis'],
    canonical: 'Old Sebilis',
    druidPort: {
      spell: 'Ring of the Combines',
      landZone: 'The Dreadlands',
      legs: [
        'Cast Ring of the Combines (Druid) to The Dreadlands spires (or Emerald Jungle if you have a Wizard/group port).',
        'Run east through Dreadlands -> Burning Woods -> south into The Emerald Jungle.',
        "From Emerald Jungle, zone south into Trakanon's Teeth, then click the Sebilis orb at the ruins (requires Trakanon Idol key)."
      ]
    },
    wizardPort: {
      spell: 'Emerald Portal / Emerald Gate',
      landZone: 'The Emerald Jungle',
      legs: [
        'Cast Emerald Portal / Emerald Gate (Wizard) directly to The Emerald Jungle.',
        "Run south-southeast to Trakanon's Teeth.",
        'Follow the wall/ruins to the Sebilis entrance and click the orb (requires Trakanon Idol key).'
      ]
    },
    overlandLegs: [
      'Head to The Emerald Jungle on Kunark (ask for an Emerald Jungle Wizard port or run via Overthere -> Skyfire -> Burning Woods -> Emerald Jungle).',
      "Zone south into Trakanon's Teeth and run to the Old Sebilis ruins.",
      'Click the teleport orb inside the Sebilis ruin wall (requires Trakanon Idol key).'
    ]
  },
  {
    aliases: ["karnor's castle", 'karnors castle', 'karnor'],
    canonical: "Karnor's Castle",
    druidPort: {
      spell: 'Ring of the Combines',
      landZone: 'The Dreadlands',
      legs: [
        'Cast Ring of the Combines (Druid) to The Dreadlands spires.',
        "Run northwest through The Dreadlands along the mountain wall to the Karnor's Castle entrance."
      ]
    },
    wizardPort: {
      spell: 'Combine Portal / Dreadlands Gate',
      landZone: 'The Dreadlands',
      legs: [
        'Cast Combine Portal / Dreadlands Gate (Wizard) to The Dreadlands spires.',
        "Run northwest through The Dreadlands to the Karnor's Castle entrance."
      ]
    },
    overlandLegs: [
      'Travel to The Dreadlands on Kunark (via Butcherblock boat -> Overthere -> Warsliks Woods -> Frontier Mountains -> Dreadlands, or get a Combine/Dreadlands port).',
      "Run northwest in The Dreadlands to Karnor's Castle."
    ]
  },
  {
    aliases: ['chardok'],
    canonical: 'Chardok',
    druidPort: {
      spell: 'Ring of the Combines',
      landZone: 'The Dreadlands',
      legs: [
        'Cast Ring of the Combines (Druid) to The Dreadlands spires.',
        'Run east across Dreadlands into Burning Woods.',
        'Follow the northern/northeastern wall of Burning Woods into Chardok.'
      ]
    },
    wizardPort: {
      spell: 'Skyfire Portal / Combine Portal',
      landZone: 'Skyfire Mountains',
      legs: [
        'Cast Skyfire Portal (Wizard) to Skyfire Mountains, then zone west into Burning Woods (or Combine Portal -> east into Burning Woods).',
        'Run north-northeast in Burning Woods to the Chardok fortress entrance.'
      ]
    },
    overlandLegs: [
      'Travel to Burning Woods on Kunark (via Dreadlands east or Overthere -> Skyfire -> Burning Woods).',
      'Head north-northeast in Burning Woods to the Chardok entrance.'
    ]
  },
  {
    aliases: ['howling stones', 'charasis'],
    canonical: 'Howling Stones',
    druidPort: {
      spell: 'Ring of the Combines',
      landZone: 'The Dreadlands',
      legs: [
        'Cast Ring of the Combines (Druid) to The Dreadlands -> run east to Burning Woods -> east to Skyfire Mountains -> north to The Overthere.',
        'From The Overthere, run north-northeast to the Howling Stones (Charasis) entrance (requires Key to Charasis).'
      ]
    },
    wizardPort: {
      spell: 'Skyfire Portal / Skyfire Gate',
      landZone: 'Skyfire Mountains',
      legs: [
        'Cast Skyfire Portal (Wizard) to Skyfire Mountains.',
        'Zone north into The Overthere (or use Worker Sledgemallet directly to The Overthere).',
        'Run to the Howling Stones (Charasis) entrance in The Overthere (requires Key to Charasis).'
      ]
    },
    overlandLegs: [
      'Take the Kunark boat (Butcherblock -> Timorous Deep -> The Overthere) or use Worker Sledgemallet.',
      'Run to the Howling Stones (Charasis) entrance in The Overthere (requires Key to Charasis).'
    ]
  },
  {
    aliases: ['skyfire mountains', 'skyfire'],
    canonical: 'Skyfire Mountains',
    druidPort: {
      spell: 'Ring of the Combines',
      landZone: 'The Dreadlands',
      legs: [
        'Cast Ring of the Combines (Druid) to The Dreadlands spires.',
        'Run east across Dreadlands into Burning Woods.',
        'Run east across Burning Woods to the Skyfire Mountains zone line.'
      ]
    },
    wizardPort: {
      spell: 'Skyfire Portal / Skyfire Gate',
      landZone: 'Skyfire Mountains',
      legs: ['Cast Skyfire Portal / Skyfire Gate (Wizard) directly into Skyfire Mountains.']
    },
    overlandLegs: [
      'Travel to The Overthere (Kunark boat from Butcherblock -> Timorous Deep -> Overthere, or Worker Sledgemallet).',
      'Zone south from The Overthere directly into Skyfire Mountains.'
    ]
  },
  {
    aliases: ["veeshan's peak", 'veeshans peak'],
    canonical: "Veeshan's Peak",
    druidPort: {
      spell: 'Ring of the Combines',
      landZone: 'The Dreadlands',
      legs: [
        'Cast Ring of the Combines (Druid) -> run east to Burning Woods -> east into Skyfire Mountains.',
        "Use Invis/SoW and run to the Veeshan's Peak spire in Skyfire Mountains (requires Key of Veeshan)."
      ]
    },
    wizardPort: {
      spell: 'Skyfire Portal / Skyfire Gate',
      landZone: 'Skyfire Mountains',
      legs: [
        'Cast Skyfire Portal (Wizard) directly to Skyfire Mountains.',
        "Run with Invis/SoW to the Veeshan's Peak spire (requires Key of Veeshan)."
      ]
    },
    overlandLegs: [
      'Travel to Skyfire Mountains on Kunark (Overthere -> south to Skyfire Mountains, or ask for a Skyfire Wizard port).',
      "Run to the Veeshan's Peak portal spire (requires Key of Veeshan)."
    ]
  },
  {
    aliases: ['city of mist'],
    canonical: 'City of Mist',
    druidPort: {
      spell: 'Ring of the Combines',
      landZone: 'The Dreadlands',
      legs: [
        'Cast Ring of the Combines (Druid) to The Dreadlands spires.',
        'Run east into Burning Woods, then south into The Emerald Jungle.',
        'From Emerald Jungle, run west-northwest to the City of Mist entrance.'
      ]
    },
    wizardPort: {
      spell: 'Emerald Portal / Emerald Gate',
      landZone: 'The Emerald Jungle',
      legs: [
        'Cast Emerald Portal (Wizard) directly to The Emerald Jungle.',
        'Run west-northwest through Emerald Jungle directly into City of Mist.'
      ]
    },
    overlandLegs: [
      'Travel to The Emerald Jungle on Kunark (via Burning Woods -> south to Emerald Jungle, or ask for an Emerald Jungle Wizard port).',
      'Run west-northwest to the City of Mist entrance.'
    ]
  },
  {
    aliases: ['lower guk', 'the ruins of old guk', 'old guk', 'gukbottom'],
    canonical: 'Lower Guk',
    druidPort: {
      spell: 'Ring of Feerrott',
      landZone: 'The Feerrott',
      legs: [
        'Cast Ring of Feerrott (Druid) to The Feerrott.',
        'Run east into Innothule Swamp, then zone into Upper Guk and descend to Lower Guk (Live or Dead side).'
      ]
    },
    wizardPort: {
      spell: 'Cazic Portal / Cazic Gate',
      landZone: 'The Feerrott',
      legs: [
        'Cast Cazic Portal (Wizard) to The Feerrott.',
        'Run east into Innothule Swamp, enter Upper Guk, and travel down into Lower Guk.'
      ]
    },
    overlandLegs: [
      'Travel to Innothule Swamp (via South Ro -> east/south, or Feerrott -> east).',
      'Enter Upper Guk and descend into Lower Guk.'
    ]
  },
  {
    aliases: ["nagafen's lair", 'solusek b', 'sol b', 'soldungb'],
    canonical: "Nagafen's Lair",
    druidPort: {
      spell: 'Ring of Lavastorm',
      landZone: 'Lavastorm Mountains',
      legs: [
        'Cast Ring of Lavastorm (Druid) to Lavastorm Mountains.',
        "Run to the Solusek's Eye / Nagafen's Lair volcano entrance."
      ]
    },
    wizardPort: {
      spell: 'Nek Portal / Nek Gate',
      landZone: 'Nektulos Forest',
      legs: [
        'Cast Nek Portal (Wizard) to Nektulos Forest.',
        "Run north into Lavastorm Mountains and enter Nagafen's Lair (Solusek B)."
      ]
    },
    overlandLegs: [
      "Travel to Nektulos Forest (west of East Commonlands) -> north to Lavastorm Mountains -> Nagafen's Lair."
    ]
  }
]
