const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const ICON_SPRITE = '/assets/icons/sprite.svg';

const CATEGORY_META = Object.freeze({
  food: { label: 'Food', icon: 'utensils' },
  sightseeing: { label: 'Sightseeing', icon: 'landmark' },
  culture: { label: 'Culture', icon: 'museum' },
  nature: { label: 'Nature', icon: 'leaf' },
  nightlife: { label: 'Nightlife', icon: 'moon' },
  shopping: { label: 'Shopping', icon: 'shopping-bag' },
  transport: { label: 'Transport', icon: 'bus' },
  other: { label: 'Other', icon: 'compass' },
});

export function createIcon(name, className = '') {
  const icon = document.createElementNS(SVG_NAMESPACE, 'svg');
  icon.classList.add('icon');
  if (className) {
    icon.classList.add(className);
  }
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('aria-hidden', 'true');
  icon.setAttribute('focusable', 'false');

  const use = document.createElementNS(SVG_NAMESPACE, 'use');
  use.setAttribute('href', `${ICON_SPRITE}#${name}`);
  icon.appendChild(use);
  return icon;
}

export function setIconLabel(element, iconName, label) {
  const labelNode = document.createElement('span');
  labelNode.className = 'icon-label';
  labelNode.textContent = label;
  element.replaceChildren(createIcon(iconName), labelNode);
}

export function createCategoryBadge(category, className = '') {
  const key =
    typeof category === 'string' ? category.trim().toLowerCase() : 'other';
  const categoryInfo = CATEGORY_META[key] ?? {
    label: typeof category === 'string' ? category : 'Other',
    icon: 'compass',
  };
  const badge = document.createElement('span');
  badge.className = `category-badge category-${CATEGORY_META[key] ? key : 'other'}`;
  if (className) {
    badge.classList.add(className);
  }

  const label = document.createElement('span');
  label.textContent = categoryInfo.label;
  badge.append(createIcon(categoryInfo.icon), label);
  return badge;
}
