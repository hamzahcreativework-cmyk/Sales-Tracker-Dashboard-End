// Venue-level access helpers.
// `assigned_venue` is stored as a comma-separated string (e.g. "Venue A, Venue B").
// An empty/null value means "all venues" (full access).

// Roles whose view AND edit rights are scoped to their assigned venues.
// 'User' is additionally read-only (handled by each modal's isReadOnly).
const VENUE_SCOPED_ROLES = ['User', 'Manager'];

export const parseAssignedVenues = (assignedVenue: string | null | undefined): string[] => {
    if (!assignedVenue) return [];
    return assignedVenue
        .split(',')
        .map(v => v.trim())
        .filter(v => v.length > 0);
};

export const serializeAssignedVenues = (venues: string[]): string =>
    venues.map(v => v.trim()).filter(v => v.length > 0).join(', ');

// True when the user's access should be limited to a subset of venues.
export const isVenueRestricted = (
    userRole: string,
    assignedVenue: string | null | undefined
): boolean => VENUE_SCOPED_ROLES.includes(userRole) && parseAssignedVenues(assignedVenue).length > 0;

// True when the user may view/open the given venue.
export const canAccessVenue = (
    userRole: string,
    assignedVenue: string | null | undefined,
    venueName: string
): boolean => {
    if (!isVenueRestricted(userRole, assignedVenue)) return true;
    return parseAssignedVenues(assignedVenue).includes(venueName);
};

// True when the user may edit/create within the given venue.
// Managers get edit rights inside their assigned venues; 'User' never edits.
export const canEditVenue = (
    userRole: string,
    assignedVenue: string | null | undefined,
    venueName: string
): boolean => {
    if (userRole === 'Admin' || userRole === 'IT') return true;
    if (userRole === 'Manager') return canAccessVenue(userRole, assignedVenue, venueName);
    return false;
};

// Filter a list of venue objects (with a `name` field) to those the user may access.
export const filterAccessibleVenues = <T extends { name: string }>(
    userRole: string,
    assignedVenue: string | null | undefined,
    venues: T[]
): T[] => {
    if (!isVenueRestricted(userRole, assignedVenue)) return venues;
    const allowed = new Set(parseAssignedVenues(assignedVenue));
    return venues.filter(v => allowed.has(v.name));
};
