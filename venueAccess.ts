// Venue-level access helpers.
// `assigned_venue` is stored as a comma-separated string (e.g. "Venue A, Venue B").
// An empty/null value means "no venue restriction".
//
// IMPORTANT: assigned_venue ONLY restricts EDIT/CREATE rights. VIEWING is never
// restricted — every user can see (read) all venues. A Manager with an assigned
// venue can only EDIT within that venue, but still sees every venue's data.

export const parseAssignedVenues = (assignedVenue: string | null | undefined): string[] => {
    if (!assignedVenue) return [];
    return assignedVenue
        .split(',')
        .map(v => v.trim())
        .filter(v => v.length > 0);
};

export const serializeAssignedVenues = (venues: string[]): string =>
    venues.map(v => v.trim()).filter(v => v.length > 0).join(', ');

// Viewing is never venue-restricted anymore — kept for call-site compatibility.
export const isVenueRestricted = (
    _userRole: string,
    _assignedVenue: string | null | undefined
): boolean => false;

// Viewing/opening any venue is always allowed.
export const canAccessVenue = (
    _userRole: string,
    _assignedVenue: string | null | undefined,
    _venueName: string
): boolean => true;

// True when the user may edit/create within the given venue.
// Admin/IT: all venues. Manager: only assigned venues (all venues if unassigned).
// Everyone else (User/Viewer/Direktor): never edits.
export const canEditVenue = (
    userRole: string,
    assignedVenue: string | null | undefined,
    venueName: string
): boolean => {
    if (userRole === 'Admin' || userRole === 'IT') return true;
    if (userRole === 'Manager') {
        const assigned = parseAssignedVenues(assignedVenue);
        return assigned.length === 0 || assigned.includes(venueName);
    }
    return false;
};

// Viewing is unrestricted, so every venue is returned regardless of assignment.
export const filterAccessibleVenues = <T extends { name: string }>(
    _userRole: string,
    _assignedVenue: string | null | undefined,
    venues: T[]
): T[] => venues;
