import {
  ApiError,
  getCurrentUser,
  logout,
  redirectToLogin,
  requestJson,
} from './api.js';
import { createCategoryBadge, createIcon, setIconLabel } from './icons.js';

const tripId = new URLSearchParams(window.location.search).get('id');
const tripName = document.getElementById('tripName');
const tripSummary = document.getElementById('tripSummary');
const tripPageStatus = document.getElementById('tripPageStatus');
const tripManagement = document.getElementById('tripManagement');
const tripEditForm = document.getElementById('tripEditForm');
const tripEditStatus = document.getElementById('tripEditStatus');
const saveTripButton = document.getElementById('saveTripButton');
const deleteTripButton = document.getElementById('deleteTripButton');
const deleteTripStatus = document.getElementById('deleteTripStatus');
const leaveTripSection = document.getElementById('leaveTripSection');
const leaveTripButton = document.getElementById('leaveTripButton');
const leaveTripStatus = document.getElementById('leaveTripStatus');
const placeSearchForm = document.getElementById('placeSearchForm');
const placeSearchInput = document.getElementById('placeSearchInput');
const searchPlacesButton = document.getElementById('searchPlacesButton');
const placeSearchStatus = document.getElementById('placeSearchStatus');
const placeResults = document.getElementById('placeResults');
const selectedPlaceNode = document.getElementById('selectedPlace');
const proposalForm = document.getElementById('proposalForm');
const proposalWorkspace = document.getElementById('proposalWorkspace');
const proposalStatus = document.getElementById('proposalStatus');
const createProposalButton = document.getElementById('createProposalButton');
const proposalResult = document.getElementById('proposalResult');
const proposalsSection = document.getElementById('proposalsSection');
const proposalsStatus = document.getElementById('proposalsStatus');
const proposalFeed = document.getElementById('proposalFeed');
const itinerarySection = document.getElementById('itinerarySection');
const exportItineraryLink = document.getElementById('exportItineraryLink');
const itineraryStatus = document.getElementById('itineraryStatus');
const approvedActivities = document.getElementById('approvedActivities');
const itineraryMapNode = document.getElementById('itineraryMap');
const itineraryDayFilter = document.getElementById('itineraryDayFilter');
const itineraryEmptyState = document.getElementById('itineraryEmptyState');
const userName = document.getElementById('userName');

let trip = null;
let selectedPlace = null;
let proposalData = [];
let proposalCountdownInterval = null;
let itineraryData = [];
let itineraryMap = null;
let itineraryMarkerLayer = null;

function showStatus(node, message, kind = '') {
  node.textContent = message;
  node.className = `message ${kind}`;
}

function createIconText(iconName, text, className = 'icon-text') {
  const content = document.createElement('span');
  content.className = className;
  content.append(createIcon(iconName), document.createTextNode(text));
  return content;
}

function formatTripDates(startDate, endDate) {
  function formatDate(value) {
    const [year, month, day] = value.split('-').map(Number);
    return new Intl.DateTimeFormat('en-US', {
      dateStyle: 'medium',
      timeZone: 'UTC',
    }).format(new Date(Date.UTC(year, month - 1, day)));
  }

  return `${formatDate(startDate)} – ${formatDate(endDate)}`;
}

function setTripDetails(details) {
  trip = details;
  exportItineraryLink.href = `/api/trips/${encodeURIComponent(
    tripId,
  )}/itinerary.ics`;
  tripName.textContent = trip.name;
  tripSummary.replaceChildren(
    createIconText('map-pin', trip.destination),
    createIconText('calendar', formatTripDates(trip.startDate, trip.endDate)),
    createIconText(
      trip.type === 'collaborative' ? 'users' : 'user',
      trip.type === 'collaborative' ? 'Group trip' : 'Solo trip',
    ),
  );

  const proposalDay = document.getElementById('proposalDay');
  proposalDay.min = trip.startDate;
  proposalDay.max = trip.endDate;

  tripManagement.hidden = trip.role !== 'organizer';
  leaveTripSection.hidden = trip.role !== 'member';
  if (trip.role === 'organizer') {
    document.getElementById('editTripName').value = trip.name;
    document.getElementById('editTripDestination').value = trip.destination;
    document.getElementById('editTripStartDate').value = trip.startDate;
    document.getElementById('editTripEndDate').value = trip.endDate;
  }
}

function clearTripFieldErrors() {
  tripEditForm.querySelectorAll('[data-trip-error-for]').forEach((node) => {
    node.textContent = '';
  });
  tripEditForm.querySelectorAll('[aria-invalid="true"]').forEach((input) => {
    input.removeAttribute('aria-invalid');
  });
}

function showTripFieldErrors(details) {
  if (!Array.isArray(details)) {
    return;
  }

  details.forEach((detail) => {
    if (
      typeof detail.field !== 'string' ||
      typeof detail.message !== 'string'
    ) {
      return;
    }

    const input = tripEditForm.elements.namedItem(detail.field);
    const errorNode = Array.from(
      tripEditForm.querySelectorAll('[data-trip-error-for]'),
    ).find((node) => node.dataset.tripErrorFor === detail.field);

    if (input instanceof HTMLElement && errorNode) {
      input.setAttribute('aria-invalid', 'true');
      errorNode.textContent = detail.message;
    }
  });
}

async function updateTripRequest(payload) {
  let expectedProposalCount;

  while (true) {
    const requestBody = { ...payload };
    if (expectedProposalCount !== undefined) {
      requestBody.confirmOutOfRangeProposalDeletion = true;
      requestBody.expectedOutOfRangeProposalCount = expectedProposalCount;
    }

    try {
      return await requestJson(`/trips/${encodeURIComponent(tripId)}`, {
        method: 'PATCH',
        body: JSON.stringify(requestBody),
      });
    } catch (error) {
      if (
        !(error instanceof ApiError) ||
        error.code !== 'OUT_OF_RANGE_PROPOSALS'
      ) {
        throw error;
      }

      const proposalCount = error.details?.proposalCount;
      if (!Number.isInteger(proposalCount) || proposalCount < 0) {
        throw error;
      }

      const confirmed = window.confirm(
        `Changing these dates will delete ${proposalCount} proposal(s) and their votes. Continue?`,
      );
      if (!confirmed) {
        return null;
      }

      expectedProposalCount = proposalCount;
    }
  }
}

async function updateTrip(event) {
  event.preventDefault();
  clearTripFieldErrors();

  if (!tripEditForm.reportValidity()) {
    return;
  }

  const formData = new FormData(tripEditForm);
  const payload = {
    name: String(formData.get('name') || ''),
    destination: String(formData.get('destination') || ''),
    startDate: String(formData.get('startDate') || ''),
    endDate: String(formData.get('endDate') || ''),
  };

  saveTripButton.disabled = true;
  showStatus(tripEditStatus, 'Saving trip changes…');

  try {
    const updatedTrip = await updateTripRequest(payload);
    if (!updatedTrip) {
      showStatus(tripEditStatus, 'No changes were made.');
      return;
    }

    setTripDetails(updatedTrip);
    showStatus(tripEditStatus, 'Trip updated.', 'success');
    await loadProposals();
    await loadApprovedActivities();
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      redirectToLogin(`/trip.html?id=${encodeURIComponent(tripId)}`);
      return;
    }

    if (error instanceof ApiError) {
      showTripFieldErrors(error.details);
    }
    showStatus(
      tripEditStatus,
      error instanceof Error ? error.message : 'Unable to update the trip.',
      'error',
    );
  } finally {
    saveTripButton.disabled = false;
  }
}

async function deleteTrip() {
  const confirmed = window.confirm(
    `Permanently delete "${trip.name}" and all its members, invitations, proposals, and votes?`,
  );
  if (!confirmed) {
    return;
  }

  deleteTripButton.disabled = true;
  showStatus(deleteTripStatus, 'Deleting trip…');

  try {
    await requestJson(`/trips/${encodeURIComponent(tripId)}`, {
      method: 'DELETE',
    });
    window.location.assign('/trips.html');
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      redirectToLogin(`/trip.html?id=${encodeURIComponent(tripId)}`);
      return;
    }

    showStatus(
      deleteTripStatus,
      error instanceof Error ? error.message : 'Unable to delete the trip.',
      'error',
    );
  } finally {
    deleteTripButton.disabled = false;
  }
}

async function leaveTrip() {
  const confirmed = window.confirm(
    `Leave "${trip.name}"? You will lose access to this trip.`,
  );
  if (!confirmed) {
    return;
  }

  leaveTripButton.disabled = true;
  showStatus(leaveTripStatus, 'Leaving trip…');

  try {
    await requestJson(`/trips/${encodeURIComponent(tripId)}/membership`, {
      method: 'DELETE',
    });
    window.location.assign('/trips.html');
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      redirectToLogin(`/trip.html?id=${encodeURIComponent(tripId)}`);
      return;
    }

    showStatus(
      leaveTripStatus,
      error instanceof Error ? error.message : 'Unable to leave the trip.',
      'error',
    );
  } finally {
    leaveTripButton.disabled = false;
  }
}

function selectPlace(place, button) {
  selectedPlace = place;
  placeResults.querySelectorAll('button').forEach((resultButton) => {
    resultButton.setAttribute('aria-pressed', String(resultButton === button));
  });
  selectedPlaceNode.replaceChildren(
    createIconText('map-pin', `Selected place: ${place.placeName}`),
  );
  selectedPlaceNode.className = 'selected-place success';
}

function renderPlaceResults(places) {
  placeResults.replaceChildren();

  if (places.length === 0) {
    showStatus(placeSearchStatus, 'No places found. Try a different search.');
    return;
  }

  places.forEach((place) => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.className = 'place-result';
    button.type = 'button';
    setIconLabel(button, 'map-pin', place.placeName);
    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', () => selectPlace(place, button));
    item.appendChild(button);
    placeResults.appendChild(item);
  });

  showStatus(
    placeSearchStatus,
    `${places.length} place(s) found. Select one to continue.`,
  );
}

async function searchPlaces(event) {
  event.preventDefault();
  const query = placeSearchInput.value.trim();

  placeResults.replaceChildren();
  selectedPlace = null;
  selectedPlaceNode.replaceChildren();
  selectedPlaceNode.className = 'selected-place';

  if (query.length < 2) {
    showStatus(
      placeSearchStatus,
      'Enter at least 2 characters to search.',
      'error',
    );
    placeSearchInput.focus();
    return;
  }

  searchPlacesButton.disabled = true;
  showStatus(placeSearchStatus, 'Searching places…');

  try {
    const places = await requestJson(
      `/places/search?q=${encodeURIComponent(query)}`,
    );
    renderPlaceResults(places);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      redirectToLogin(`/trip.html?id=${encodeURIComponent(tripId)}`);
      return;
    }

    const message =
      error instanceof ApiError && error.status === 429
        ? 'Please wait a moment before searching again.'
        : error instanceof Error
          ? error.message
          : 'Unable to search places.';
    showStatus(placeSearchStatus, message, 'error');
  } finally {
    searchPlacesButton.disabled = false;
  }
}

function clearFieldErrors() {
  proposalForm.querySelectorAll('[data-error-for]').forEach((node) => {
    node.textContent = '';
  });
  proposalForm.querySelectorAll('[aria-invalid="true"]').forEach((input) => {
    input.removeAttribute('aria-invalid');
  });
}

function showFieldErrors(details) {
  if (!Array.isArray(details)) {
    return;
  }

  details.forEach((detail) => {
    if (
      typeof detail.field !== 'string' ||
      typeof detail.message !== 'string'
    ) {
      return;
    }

    const input = proposalForm.elements.namedItem(detail.field);
    const errorNode = Array.from(
      proposalForm.querySelectorAll('[data-error-for]'),
    ).find((node) => node.dataset.errorFor === detail.field);

    if (input instanceof RadioNodeList && detail.field === 'category') {
      const categoryField = proposalForm.querySelector('.category-field');
      if (categoryField && errorNode) {
        categoryField.setAttribute('aria-invalid', 'true');
        errorNode.textContent = detail.message;
      }
    } else if (input instanceof HTMLElement && errorNode) {
      input.setAttribute('aria-invalid', 'true');
      errorNode.textContent = detail.message;
    }
  });
}

function formatDeadline(value) {
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function renderProposalResult(proposal) {
  const heading = document.createElement('h2');
  heading.textContent = 'Your proposal';

  const place = document.createElement('p');
  place.className = 'proposal-result-place';
  place.textContent = proposal.placeName;

  const schedule = document.createElement('p');
  schedule.className = 'icon-text';
  schedule.append(
    createIcon('calendar'),
    document.createTextNode(
      `${proposal.day} · ${proposal.startTime}–${proposal.endTime}`,
    ),
  );

  const category = createCategoryBadge(proposal.category);

  const status = document.createElement('p');
  status.className = 'proposal-status-badge';
  const statusMeta = getProposalStatusMeta(
    proposal.status,
    proposal.status === 'open',
  );
  status.dataset.status = statusMeta.key;
  status.append(
    createIcon(statusMeta.icon),
    document.createTextNode(
      proposal.status === 'approved'
        ? 'Approved and added to the itinerary.'
        : `Open for voting until ${formatDeadline(proposal.votingDeadline)}.`,
    ),
  );

  proposalResult.replaceChildren(heading, place, schedule, category, status);
  proposalResult.hidden = false;
}

function renderApprovedActivities(proposals) {
  approvedActivities.replaceChildren();
  itineraryData = proposals;
  const selectedDay = itineraryDayFilter.value;
  const days = [...new Set(proposals.map((proposal) => proposal.day))].sort();

  itineraryDayFilter.replaceChildren();
  const allDays = document.createElement('option');
  allDays.value = '';
  allDays.textContent = 'All days';
  itineraryDayFilter.appendChild(allDays);

  days.forEach((day) => {
    const option = document.createElement('option');
    option.value = day;
    option.textContent = formatItineraryDay(day);
    itineraryDayFilter.appendChild(option);
  });
  itineraryDayFilter.value = days.includes(selectedDay) ? selectedDay : '';

  if (proposals.length === 0) {
    itineraryMapNode.hidden = true;
    itineraryEmptyState.hidden = false;
    showStatus(itineraryStatus, '');
    return;
  }

  itineraryEmptyState.hidden = true;
  itineraryMapNode.hidden = false;
  renderItinerarySelection();

  showStatus(itineraryStatus, '');
}

function formatItineraryDay(value) {
  const [year, month, day] = value.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function renderItinerarySelection() {
  approvedActivities.replaceChildren();
  const selectedDay = itineraryDayFilter.value;
  const visibleProposals = selectedDay
    ? itineraryData.filter((proposal) => proposal.day === selectedDay)
    : itineraryData;

  const grouped = new Map();
  visibleProposals.forEach((proposal) => {
    const dayItems = grouped.get(proposal.day) ?? [];
    dayItems.push(proposal);
    grouped.set(proposal.day, dayItems);
  });

  grouped.forEach((dayProposals, day) => {
    const dayItem = document.createElement('li');
    dayItem.className = 'itinerary-day';

    const dayHeading = document.createElement('h3');
    setIconLabel(dayHeading, 'calendar', formatItineraryDay(day));

    const dayList = document.createElement('ol');
    dayList.className = 'itinerary-day-list';

    dayProposals
      .sort((left, right) => left.startTime.localeCompare(right.startTime))
      .forEach((proposal) => {
        const item = document.createElement('li');
        const heading = document.createElement('h4');
        heading.textContent = proposal.placeName;

        const schedule = document.createElement('p');
        schedule.className = 'icon-text';
        schedule.append(
          createIcon('clock'),
          document.createTextNode(`${proposal.startTime}–${proposal.endTime}`),
        );

        const category = createCategoryBadge(
          proposal.category,
          'activity-category',
        );

        item.append(heading, schedule, category);
        dayList.appendChild(item);
      });

    dayItem.append(dayHeading, dayList);
    approvedActivities.appendChild(dayItem);
  });

  renderItineraryMap(visibleProposals);
}

function renderItineraryMap(proposals) {
  if (!window.L) {
    showStatus(
      itineraryStatus,
      'The map library could not be loaded.',
      'error',
    );
    return;
  }

  if (!itineraryMap) {
    itineraryMap = window.L.map(itineraryMapNode, {
      scrollWheelZoom: false,
    });
    window.L.Icon.Default.imagePath = '/vendor/leaflet/images/';
    window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(itineraryMap);
  }

  if (itineraryMarkerLayer) {
    itineraryMap.removeLayer(itineraryMarkerLayer);
  }

  itineraryMarkerLayer = window.L.layerGroup().addTo(itineraryMap);
  const bounds = [];

  proposals.forEach((proposal) => {
    const position = [proposal.latitude, proposal.longitude];
    const marker = window.L.marker(position);
    const popup = document.createElement('div');
    const placeName = document.createElement('strong');
    placeName.textContent = proposal.placeName;
    const schedule = document.createElement('p');
    schedule.textContent = `${formatItineraryDay(proposal.day)} · ${proposal.startTime}–${proposal.endTime}`;
    popup.append(placeName, schedule);
    marker.bindPopup(popup);
    itineraryMarkerLayer.addLayer(marker);
    bounds.push(position);
  });

  if (bounds.length === 1) {
    itineraryMap.setView(bounds[0], 13);
  } else if (bounds.length > 1) {
    itineraryMap.fitBounds(bounds, { padding: [30, 30] });
  } else {
    itineraryMap.setView([0, 0], 2);
  }

  itineraryMap.invalidateSize();
}

function createRemoveProposalButton(proposal) {
  const button = document.createElement('button');
  button.className = 'button button-secondary';
  button.type = 'button';
  setIconLabel(button, 'trash', 'Remove proposal');
  button.addEventListener('click', () =>
    removeProposal(proposal.id, proposal.placeName),
  );
  return button;
}

function renderProposals(proposals) {
  proposalFeed.replaceChildren();

  if (proposals.length === 0) {
    showStatus(proposalsStatus, '');
    const empty = document.createElement('li');
    empty.className = 'empty-state inline-empty-state';
    const icon = createIcon('sparkles', 'empty-state-icon');
    const heading = document.createElement('h3');
    heading.textContent = 'No proposals yet';
    const description = document.createElement('p');
    description.textContent =
      'Be the first to suggest an activity for this trip.';
    empty.append(icon, heading, description);
    proposalFeed.appendChild(empty);
    return;
  }

  showStatus(proposalsStatus, '');
  proposals.forEach((proposal) => {
    const item = document.createElement('li');
    const heading = document.createElement('h3');
    heading.textContent = proposal.placeName;

    const schedule = document.createElement('p');
    schedule.className = 'icon-text';
    schedule.append(
      createIcon('calendar'),
      document.createTextNode(
        `${proposal.day} · ${proposal.startTime}–${proposal.endTime}`,
      ),
    );

    const category = createCategoryBadge(
      proposal.category,
      'proposal-category',
    );

    const counts = document.createElement('div');
    counts.className = 'proposal-vote-counts';
    const forCount = document.createElement('span');
    forCount.className = 'icon-text';
    forCount.append(
      createIcon('thumbs-up'),
      document.createTextNode(`For: ${proposal.forVotes}`),
    );
    const againstCount = document.createElement('span');
    againstCount.className = 'icon-text';
    againstCount.append(
      createIcon('thumbs-down'),
      document.createTextNode(`Against: ${proposal.againstVotes}`),
    );
    counts.append(forCount, againstCount);

    const remainingTime = getRemainingVotingTime(proposal.votingDeadline);
    const votingIsOpen = proposal.status === 'open' && remainingTime !== null;
    const status = document.createElement('p');
    status.className = 'proposal-status-badge';
    const statusMeta = getProposalStatusMeta(proposal.status, votingIsOpen);
    status.dataset.status = statusMeta.key;
    status.append(
      createIcon(statusMeta.icon),
      document.createTextNode(statusMeta.label),
    );
    item.append(heading, schedule, category, counts, status);

    if (votingIsOpen) {
      const remaining = document.createElement('p');
      remaining.className = 'proposal-remaining';
      remaining.dataset.proposalRemaining = proposal.id;
      const remainingLabel = document.createElement('span');
      remainingLabel.dataset.countdownLabel = '';
      remainingLabel.textContent = `Time remaining: ${remainingTime}`;
      remaining.append(createIcon('clock'), remainingLabel);
      item.appendChild(remaining);

      const actions = document.createElement('div');
      actions.className = 'proposal-vote-actions';

      ['for', 'against'].forEach((value) => {
        const button = document.createElement('button');
        button.className = 'button button-secondary';
        button.type = 'button';
        setIconLabel(
          button,
          value === 'for' ? 'thumbs-up' : 'thumbs-down',
          `Vote ${value}`,
        );
        button.setAttribute(
          'aria-pressed',
          String(proposal.userVote === value),
        );
        button.addEventListener('click', () => castVote(proposal.id, value));
        actions.appendChild(button);
      });

      if (proposal.userVote !== null) {
        const withdrawButton = document.createElement('button');
        withdrawButton.className = 'button button-secondary';
        withdrawButton.type = 'button';
        setIconLabel(withdrawButton, 'undo', 'Withdraw vote');
        withdrawButton.addEventListener('click', () =>
          castVote(proposal.id, proposal.userVote),
        );
        actions.appendChild(withdrawButton);
      }

      item.appendChild(actions);
    } else {
      const closed = document.createElement('p');
      closed.className = 'proposal-closed';
      closed.append(
        createIcon('lock'),
        document.createTextNode('Voting is closed.'),
      );
      item.appendChild(closed);
    }

    if (trip.role === 'organizer') {
      const actions = document.createElement('div');
      actions.className = 'proposal-vote-actions';

      if (proposal.status === 'open') {
        const closeButton = document.createElement('button');
        closeButton.className = 'button button-secondary';
        closeButton.type = 'button';
        setIconLabel(closeButton, 'lock', 'Close voting');
        closeButton.addEventListener('click', () =>
          performOrganizerAction(proposal.id, 'close'),
        );
        actions.appendChild(closeButton);
      } else if (proposal.status === 'tied') {
        ['approve', 'reject'].forEach((decision) => {
          const button = document.createElement('button');
          button.className = 'button button-secondary';
          button.type = 'button';
          setIconLabel(
            button,
            decision === 'approve' ? 'check-circle' : 'x-circle',
            `${decision[0].toUpperCase()}${decision.slice(1)} tie`,
          );
          button.addEventListener('click', () =>
            performOrganizerAction(proposal.id, 'resolve', decision),
          );
          actions.appendChild(button);
        });
      }

      actions.appendChild(createRemoveProposalButton(proposal));

      if (actions.childElementCount > 0) {
        item.appendChild(actions);
      }
    } else if (proposal.isAuthor && votingIsOpen) {
      const actions = document.createElement('div');
      actions.className = 'proposal-vote-actions';
      actions.appendChild(createRemoveProposalButton(proposal));
      item.appendChild(actions);
    }

    proposalFeed.appendChild(item);
  });
}

function getRemainingVotingTime(deadline) {
  const remainingMinutes = Math.ceil(
    (new Date(deadline).getTime() - Date.now()) / 60_000,
  );
  if (remainingMinutes <= 0) {
    return null;
  }

  const days = Math.floor(remainingMinutes / (24 * 60));
  const hours = Math.floor((remainingMinutes % (24 * 60)) / 60);
  const minutes = remainingMinutes % 60;
  const parts = [];

  if (days > 0) {
    parts.push(`${days}d`);
  }
  if (hours > 0) {
    parts.push(`${hours}h`);
  }
  if (minutes > 0 || parts.length === 0) {
    parts.push(`${minutes}m`);
  }

  return parts.join(' ');
}

function getProposalStatusLabel(status, votingIsOpen) {
  if (status === 'open') {
    return votingIsOpen ? 'Voting open' : 'Voting deadline passed';
  }
  if (status === 'tied') {
    return 'Tied · organizer decision pending';
  }
  if (status === 'approved') {
    return 'Approved';
  }
  if (status === 'rejected_conflict') {
    return 'Rejected · schedule conflict';
  }
  return 'Rejected';
}

function getProposalStatusMeta(status, votingIsOpen) {
  const statuses = {
    open: {
      key: votingIsOpen ? 'open' : 'expired',
      icon: votingIsOpen ? 'clock' : 'alert-triangle',
    },
    tied: { key: 'tied', icon: 'scale' },
    approved: { key: 'approved', icon: 'check-circle' },
    rejected_conflict: { key: 'conflict', icon: 'alert-triangle' },
    rejected: { key: 'rejected', icon: 'x-circle' },
  };
  const metadata = statuses[status] ?? statuses.rejected;
  return {
    ...metadata,
    label: getProposalStatusLabel(status, votingIsOpen),
  };
}

async function loadProposals() {
  try {
    proposalData = await requestJson(
      `/trips/${encodeURIComponent(tripId)}/proposals`,
    );
    renderProposals(proposalData);
    proposalsSection.hidden = false;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      redirectToLogin(`/trip.html?id=${encodeURIComponent(tripId)}`);
      return;
    }

    showStatus(
      proposalsStatus,
      error instanceof Error ? error.message : 'Unable to load proposals.',
      'error',
    );
    proposalsSection.hidden = false;
  }
}

async function updateProposalCountdowns() {
  let deadlineReached = false;

  proposalFeed
    .querySelectorAll('[data-proposal-remaining]')
    .forEach((remainingNode) => {
      const proposal = proposalData.find(
        (item) => item.id === remainingNode.dataset.proposalRemaining,
      );
      if (!proposal) {
        return;
      }

      const remaining = getRemainingVotingTime(proposal.votingDeadline);
      if (remaining === null) {
        deadlineReached = true;
      } else {
        const label = remainingNode.querySelector('[data-countdown-label]');
        if (label) {
          label.textContent = `Time remaining: ${remaining}`;
        }
      }
    });

  if (deadlineReached) {
    await loadProposals();
    await loadApprovedActivities();
  }
}

async function castVote(proposalId, value) {
  proposalFeed.querySelectorAll('button').forEach((button) => {
    button.disabled = true;
  });

  try {
    const result = await requestJson(
      `/trips/${encodeURIComponent(tripId)}/proposals/${encodeURIComponent(
        proposalId,
      )}/vote`,
      {
        method: 'POST',
        body: JSON.stringify({ value }),
      },
    );

    proposalData = proposalData.map((proposal) =>
      proposal.id === proposalId ? { ...proposal, ...result } : proposal,
    );
    renderProposals(proposalData);
    showStatus(
      proposalsStatus,
      result.userVote === null
        ? 'Your vote was withdrawn.'
        : 'Your vote was recorded.',
      'success',
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      redirectToLogin(`/trip.html?id=${encodeURIComponent(tripId)}`);
      return;
    }

    const message =
      error instanceof Error ? error.message : 'Unable to submit your vote.';
    if (error instanceof ApiError && error.status === 409) {
      await loadProposals();
      await loadApprovedActivities();
    }
    showStatus(proposalsStatus, message, 'error');
  } finally {
    proposalFeed.querySelectorAll('button').forEach((button) => {
      button.disabled = false;
    });
  }
}

async function removeProposal(proposalId, placeName) {
  const confirmed = window.confirm(
    `Remove "${placeName}"? Its votes will also be deleted.`,
  );
  if (!confirmed) {
    return;
  }

  proposalFeed.querySelectorAll('button').forEach((button) => {
    button.disabled = true;
  });

  try {
    await requestJson(
      `/trips/${encodeURIComponent(tripId)}/proposals/${encodeURIComponent(
        proposalId,
      )}`,
      { method: 'DELETE' },
    );
    await loadProposals();
    await loadApprovedActivities();
    showStatus(proposalsStatus, 'Proposal removed.', 'success');
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      redirectToLogin(`/trip.html?id=${encodeURIComponent(tripId)}`);
      return;
    }

    if (error instanceof ApiError && error.status === 409) {
      await loadProposals();
      await loadApprovedActivities();
    }
    showStatus(
      proposalsStatus,
      error instanceof Error ? error.message : 'Unable to remove the proposal.',
      'error',
    );
  } finally {
    proposalFeed.querySelectorAll('button').forEach((button) => {
      button.disabled = false;
    });
  }
}

async function performOrganizerAction(proposalId, action, decision) {
  proposalFeed.querySelectorAll('button').forEach((button) => {
    button.disabled = true;
  });

  const options = { method: 'POST' };
  if (decision) {
    options.body = JSON.stringify({ decision });
  }

  try {
    const result = await requestJson(
      `/trips/${encodeURIComponent(tripId)}/proposals/${encodeURIComponent(
        proposalId,
      )}/${action}`,
      options,
    );
    await loadProposals();
    await loadApprovedActivities();
    showStatus(
      proposalsStatus,
      `Proposal status: ${getProposalStatusLabel(result.status, false)}.`,
      'success',
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      redirectToLogin(`/trip.html?id=${encodeURIComponent(tripId)}`);
      return;
    }

    if (error instanceof ApiError && error.status === 409) {
      await loadProposals();
      await loadApprovedActivities();
    }
    showStatus(
      proposalsStatus,
      error instanceof Error ? error.message : 'Unable to update the proposal.',
      'error',
    );
  } finally {
    proposalFeed.querySelectorAll('button').forEach((button) => {
      button.disabled = false;
    });
  }
}

async function loadApprovedActivities() {
  try {
    const proposals = await requestJson(
      `/trips/${encodeURIComponent(tripId)}/itinerary`,
    );
    renderApprovedActivities(proposals);
    itinerarySection.hidden = false;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      redirectToLogin(`/trip.html?id=${encodeURIComponent(tripId)}`);
      return;
    }

    showStatus(
      itineraryStatus,
      error instanceof Error
        ? error.message
        : 'Unable to load approved activities.',
      'error',
    );
    itinerarySection.hidden = false;
  }
}

async function createProposal(event) {
  event.preventDefault();
  clearFieldErrors();

  if (!selectedPlace) {
    showStatus(proposalStatus, 'Search for and select a place first.', 'error');
    placeSearchInput.focus();
    return;
  }

  if (!proposalForm.reportValidity()) {
    return;
  }

  const formData = new FormData(proposalForm);
  const payload = {
    placeName: selectedPlace.placeName,
    latitude: selectedPlace.latitude,
    longitude: selectedPlace.longitude,
    category: String(formData.get('category') || ''),
    day: String(formData.get('day') || ''),
    startTime: String(formData.get('startTime') || ''),
    endTime: String(formData.get('endTime') || ''),
    note: String(formData.get('note') || ''),
    votingDurationHours: Number(formData.get('votingDurationHours')),
  };

  createProposalButton.disabled = true;
  showStatus(proposalStatus, 'Creating proposal…');

  try {
    const proposal = await requestJson(
      `/trips/${encodeURIComponent(tripId)}/proposals`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );

    const confirmation =
      proposal.status === 'approved'
        ? 'Activity approved and added to the itinerary.'
        : `Proposal created. Voting is open until ${formatDeadline(
            proposal.votingDeadline,
          )}.`;
    showStatus(proposalStatus, confirmation, 'success');
    renderProposalResult(proposal);
    await loadProposals();
    await loadApprovedActivities();
    proposalForm.reset();
    document.getElementById('votingDurationHours').value = '24';
    selectedPlace = null;
    selectedPlaceNode.replaceChildren();
    selectedPlaceNode.className = 'selected-place';
    placeResults.replaceChildren();
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      redirectToLogin(`/trip.html?id=${encodeURIComponent(tripId)}`);
      return;
    }

    if (error instanceof ApiError) {
      showFieldErrors(error.details);
    }
    const message =
      error instanceof Error ? error.message : 'Unable to create the proposal.';
    showStatus(proposalStatus, message, 'error');
  } finally {
    createProposalButton.disabled = false;
  }
}

async function initialize() {
  const logoutButton = document.getElementById('logoutButton');
  logoutButton.addEventListener('click', async () => {
    try {
      await logout();
    } catch (error) {
      showStatus(
        tripPageStatus,
        error instanceof Error ? error.message : 'Unable to log out.',
        'error',
      );
    }
  });

  if (
    !tripId ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      tripId,
    )
  ) {
    showStatus(tripPageStatus, 'Trip not found.', 'error');
    return;
  }

  try {
    const user = await getCurrentUser();
    setIconLabel(userName, 'user', user.name);
    const trips = await requestJson('/trips');
    const currentTrip = trips.find((item) => item.id === tripId);

    if (!currentTrip) {
      showStatus(
        tripPageStatus,
        'Trip not found or you are not a member.',
        'error',
      );
      proposalForm.hidden = true;
      return;
    }

    setTripDetails(currentTrip);
    if (currentTrip.role === 'organizer') {
      tripEditForm.addEventListener('submit', updateTrip);
      deleteTripButton.addEventListener('click', deleteTrip);
    } else {
      leaveTripButton.addEventListener('click', leaveTrip);
    }
    proposalWorkspace.hidden = false;
    placeSearchForm.addEventListener('submit', searchPlaces);
    proposalForm.addEventListener('submit', createProposal);
    itineraryDayFilter.addEventListener('change', renderItinerarySelection);
    await loadProposals();
    await loadApprovedActivities();
    if (proposalCountdownInterval === null) {
      proposalCountdownInterval = window.setInterval(
        updateProposalCountdowns,
        60_000,
      );
    }
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      redirectToLogin(`/trip.html?id=${encodeURIComponent(tripId)}`);
      return;
    }

    showStatus(
      tripPageStatus,
      error instanceof Error ? error.message : 'Unable to load this trip.',
      'error',
    );
    proposalForm.hidden = true;
  }
}

initialize();
