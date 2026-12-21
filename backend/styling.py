"""Wardrobe roles and deterministic checks on stylist responses."""
import re

NEW_ACCESSORIES = {"Scarves": "scarf", "Hats": "hat", "Belts": "belt", "Sunglasses": "sunglasses"}
ACCESSORIES = {"bag", *NEW_ACCESSORIES.values()}
ROLES = {
    "tops": "top", "sweaters": "top", "bottoms": "bottom",
    "dresses": "full", "jumpsuits": "full", "outerwear": "layer",
    "shoes": "shoes", "bags": "bag",
    **{category.lower(): value for category, value in NEW_ACCESSORIES.items()},
}
ORDER = ("top", "full", "layer", "bottom", "bag", *NEW_ACCESSORIES.values(), "shoes")


def within_limits(roles):
    distinct = set(roles)
    return len(distinct) == len(roles) and len(distinct & ACCESSORIES) <= 2


def role(item):
    category = item.get("category", "").strip().lower()
    if category != "activewear":
        return ROLES.get(category)
    name = item.get("name", "").lower()
    if re.search(r"\b(leggings?|pants|tights|shorts|joggers|sweatpants|skirt|מכנסיים|מכנסי|טייץ)\b", name):
        return "bottom"
    if re.search(r"\b(top|t-shirt|shirt|tee|tank|bra|hoodie|sweatshirt|jersey|חולצה|חולצת|גופייה|גופיה)\b", name):
        return "top"
    return None


def possible(roles, anchor_role):
    separates = {"top", "bottom"} <= roles
    if anchor_role in ("top", "bottom"):
        return separates
    return separates or "full" in roles


def validate(looks, wardrobe, anchor):
    if isinstance(looks, dict):
        looks = looks.get("looks", [looks])
    if not isinstance(looks, list):
        return []
    needs_shoes = "shoes" in wardrobe.values()
    accepted, seen = [], set()
    for look in looks:
        if not isinstance(look, dict):
            continue
        ids, note = look.get("ids"), look.get("explanation")
        if not isinstance(ids, list) or not 1 <= len(ids) <= 6:
            continue
        if not isinstance(note, str) or not 0 < len(note.strip()) <= 500:
            continue
        ids = [str(i) if type(i) is int else i for i in ids]
        if any(not isinstance(i, str) or i not in wardrobe for i in ids):
            continue
        if anchor and anchor not in ids:
            continue
        roles = [wardrobe[i] for i in ids]
        if not within_limits(roles) or (needs_shoes and "shoes" not in roles):
            continue
        if set(roles) - ACCESSORIES - {"layer", "shoes"} not in ({"full"}, {"top", "bottom"}):
            continue
        key = frozenset(ids)
        if key not in seen:
            seen.add(key)
            ordered = sorted(ids, key=lambda i: ORDER.index(wardrobe[i]))
            accepted.append(dict(ids=ordered, explanation=note.strip()))
            if len(accepted) == 3:
                break
    return accepted
