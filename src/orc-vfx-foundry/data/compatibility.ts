import type { IVfxCompatibilityMapping } from '../contracts/types';

/**
 * Proposed mappings for the 11 currently-empty ORC slugs (`pack: ''`, `effect: ''`).
 * Read-only recommendation table: never mutates `existing-entries.json` or existing slugs.
 */
export const RETIRED_SLUG_COMPATIBILITY: readonly IVfxCompatibilityMapping[] = [
  {
    existingSlug: 'nova.frost',
    existingName: 'Frost Nova',
    suggestedRecipeId: 'spell.frost-nova',
    suggestedEntrySlug: 'fx.spell.frost-nova',
    notes: 'Direct procedural TSL replacement: expanding frost ring, ice shards, cold mist.',
  },
  {
    existingSlug: 'aura.arcane',
    existingName: 'Arcane Aura',
    suggestedRecipeId: 'spell.aegis',
    suggestedEntrySlug: 'fx.spell.aegis',
    notes: 'Matches actor-anchored looping arcane/force aura; tintable to pure violet.',
  },
  {
    existingSlug: 'shield.frost',
    existingName: 'Frost Dome',
    suggestedRecipeId: 'spell.aegis',
    suggestedEntrySlug: 'fx.spell.aegis',
    notes: 'Hemispherical actor shell; apply icy cyan tint preset for Frost Dome read.',
  },
  {
    existingSlug: 'enchant.light',
    existingName: 'Light Enchantment',
    suggestedRecipeId: 'prop.shrine-radiance',
    suggestedEntrySlug: 'fx.prop.shrine-radiance',
    notes: 'Fixture-anchored golden radiance loop; or pair with spell.veil for compact tokens.',
  },
  {
    existingSlug: 'bolt.shadow',
    existingName: 'Shadow Bolt',
    suggestedRecipeId: 'spell.shadow-bolt',
    suggestedEntrySlug: 'fx.spell.shadow-bolt',
    notes: 'Direct Between-anchored dark violet projectile with spell.shadow-bolt.impact handoff.',
  },
  {
    existingSlug: 'strike.hammer',
    existingName: 'Hammer Strike',
    suggestedRecipeId: 'spell.thunderwave',
    suggestedEntrySlug: 'fx.spell.thunderwave',
    notes: 'Expanding shockwave ring, pressure shell, and dust burst for heavy physical strikes.',
  },
  {
    existingSlug: 'barrier.fire',
    existingName: 'Wall of Fire',
    suggestedRecipeId: 'spell.wall-of-fire',
    suggestedEntrySlug: 'fx.spell.wall-of-fire',
    notes: 'Direct looping curtain of rising flames and embers anchored along cells.',
  },
  {
    existingSlug: 'beacon.storm',
    existingName: 'Storm Beacon',
    suggestedRecipeId: 'prop.ward-obelisk',
    suggestedEntrySlug: 'fx.prop.ward-obelisk',
    notes: 'Standing GM-placed beacon loop with rotating sigil ring and vertical force/storm veins.',
  },
  {
    existingSlug: 'shield.energy',
    existingName: 'Energy Shield',
    suggestedRecipeId: 'spell.aegis',
    suggestedEntrySlug: 'fx.spell.aegis',
    notes: 'Direct actor-anchored looping force fresnel shield dome fitting token footprint.',
  },
  {
    existingSlug: 'marker.click',
    existingName: 'Click Marker',
    suggestedRecipeId: 'spell.arcane-missile.impact',
    suggestedEntrySlug: 'fx.spell.arcane-missile.impact',
    notes: 'Short crisp ground sigil burst (scale 0.55) until dedicated UI decal pack ships.',
  },
  {
    existingSlug: 'marker.quest',
    existingName: 'Quest Marker',
    suggestedRecipeId: 'spell.veil',
    suggestedEntrySlug: 'fx.spell.veil',
    notes: 'Low-opacity looping actor aura with gentle golden motes and footprint ring.',
  },
];
