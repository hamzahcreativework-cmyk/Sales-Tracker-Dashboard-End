import React, { useState, useMemo, useEffect, useRef } from 'react';
import { CalendarEventEntry, UserRole, DealingEntry, EventStatus, BookingStatus } from './types';
import { PlusIcon, GridIcon, ListIcon, CloseIcon, WarningIcon, PdfIcon } from './Icons';
import AddEventModal from './AddEventModal';
import { supabase } from './supabaseClient';
import CalendarGrid from './CalendarGrid';
import EventDetailModal from './EventDetailModal';
import { ActiveView } from './App';
import { useVenues } from './VenueContext';
import AgendaView from './AgendaView';
import { dateUtils } from './dateUtils';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { VENUE_GROUPS, resolveVenueFilter } from './constants';
import { parseAssignedVenues, isVenueRestricted as checkVenueRestricted, canAccessVenue, canEditVenue, filterAccessibleVenues } from './venueAccess';

interface CalendarEventViewProps {
    userRole: UserRole;
    venueName?: string;
    setActiveView: (view: ActiveView) => void;
    assignedVenue: string | null;
    selectedEventId?: number;
}

const VENUE_COLORS = [
    '#3B82F6', '#8B5CF6', '#EC4899', '#6366F1',
    '#14B8A6', '#F97316', '#06B6D4', '#F43F5E',
    '#10B981', '#F59E0B', '#7C3AED'
];

const getVenueColor = (venueName: string): string => {
    let hash = 0;
    for (let i = 0; i < venueName.length; i++) {
        hash = venueName.charCodeAt(i) + ((hash << 5) - hash);
    }
    return VENUE_COLORS[Math.abs(hash) % VENUE_COLORS.length];
};

const CalendarEventView: React.FC<CalendarEventViewProps> = ({ userRole, venueName, setActiveView, assignedVenue, selectedEventId }) => {
    const { venues: VENUES } = useVenues();
    const [eventsForGrid, setEventsForGrid] = useState<CalendarEventEntry[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isAddEventModalOpen, setIsAddEventModalOpen] = useState(false);
    const [selectedDate, setSelectedDate] = useState<string | null>(null);
    const [selectedEvent, setSelectedEvent] = useState<CalendarEventEntry | null>(null);
    const [currentDate, setCurrentDate] = useState(new Date());
    const [viewMode, setViewMode] = useState<'month' | 'agenda'>('month');
    const [bookingStatusFilter, setBookingStatusFilter] = useState<BookingStatus | ''>('');
    const [waktuAcaraFilter, setWaktuAcaraFilter] = useState<string>('');
    const [selectedWeek, setSelectedWeek] = useState<number | ''>('');
    const [selectedVenuePopup, setSelectedVenuePopup] = useState<string | null>(null);
    const fetchRequestIdRef = useRef(0);
    
    const assignedVenueList = parseAssignedVenues(assignedVenue);
    const isVenueRestricted = checkVenueRestricted(userRole, assignedVenue);
    // When restricted to a single venue, force that venue; otherwise respect the chosen venueName
    // (but constrain it to the assigned set when restricted to multiple venues).
    const effectiveVenueName = isVenueRestricted
        ? (assignedVenueList.length === 1 ? assignedVenueList[0] : (venueName && assignedVenueList.includes(venueName) ? venueName : undefined))
        : venueName;

    const groupedVenueNames = new Set(Object.values(VENUE_GROUPS).flatMap(g => g.venues));
    const displayedVenues = isVenueRestricted ? filterAccessibleVenues(userRole, assignedVenue, VENUES) : VENUES;
    const ungroupedVenues = displayedVenues.filter(v => !groupedVenueNames.has(v.name));
    // Lock the dropdown only when the user is pinned to exactly one venue.
    const isVenueDropdownDisabled = isVenueRestricted && assignedVenueList.length === 1;
    const defaultVenueValue = effectiveVenueName || '';

    const resolvedVenues = effectiveVenueName
        ? resolveVenueFilter(effectiveVenueName)
        : (isVenueRestricted ? assignedVenueList : null);
    const isGroupFilter = resolvedVenues !== null;
    const effectiveSingleVenue = !isGroupFilter ? effectiveVenueName : null;

    const fetchEvents = async () => {
        const requestId = ++fetchRequestIdRef.current;
        setIsLoading(true);
        try {
            console.log('Fetching events for venue:', effectiveVenueName, 'resolved:', resolvedVenues);

            const PAGE_SIZE = 1000;
            let allData: any[] = [];
            let from = 0;
            let hasMore = true;

            while (hasMore) {
                let query = supabase.from('deals').select('*').range(from, from + PAGE_SIZE - 1);
                if (isGroupFilter && resolvedVenues) {
                    query = query.in('namaVenue', resolvedVenues);
                } else if (effectiveSingleVenue) {
                    query = query.eq('namaVenue', effectiveSingleVenue);
                }
                const { data, error: fetchError } = await query;
                if (requestId !== fetchRequestIdRef.current) {
                    return;
                }
                if (fetchError) {
                    console.error('Error fetching deals for calendar:', fetchError.message);
                    alert('Gagal memuat data event.');
                    return;
                }
                if (data && data.length > 0) {
                    allData = allData.concat(data);
                    from += PAGE_SIZE;
                    hasMore = data.length === PAGE_SIZE;
                } else {
                    hasMore = false;
                }
            }

            if (requestId !== fetchRequestIdRef.current) {
                return;
            }

            const deals = allData as DealingEntry[];
            console.log('Fetched deals for calendar:', deals);
            const mapBookingStatusToEventStatus = (bookingStatus: DealingEntry['jenisBooking']): EventStatus => {
                switch (bookingStatus) {
                    case 'Lunas':
                    case 'Booking':
                        return 'Confirmed';
                    case 'Waiting List':
                        return 'Waiting List';
                    case 'DP':
                    case 'Soft Booking':
                    default:
                        return 'Tentative';
                }
            };
            const mappedEvents = deals.map(deal => ({
                id: deal.id,
                eventName: deal.namaClient,
                venueName: deal.namaVenue,
                venueLokasi: (deal as any).venueLokasi || undefined,
                marketingName: deal.namaMarketing,
                paxCount: deal.totalPax,
                waktuAcara: (deal as any).waktuAcara || undefined,
                eventType: deal.jenisAcara,
                weddingType: deal.weddingType,
                bookingDate: deal.tanggalBooking,
                eventDate: deal.tanggalAcara,
                sumberData: deal.sumberData,
                status: mapBookingStatusToEventStatus(deal.jenisBooking),
                jenisBooking: deal.jenisBooking,
                eventOrder: deal.eventOrder || 1,
                notes: `Pax: ${deal.namaPax}, Pelunasan: ${deal.tanggalPelunasan || 'N/A'}`
            }));
            console.log('Mapped events:', mappedEvents);
            setEventsForGrid(mappedEvents);
        } catch (err) {
            console.error('Unexpected error in fetchEvents:', err);
            alert('Terjadi kesalahan tak terduga saat memuat data event.');
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        fetchEvents();
    }, [effectiveVenueName]);

    useEffect(() => {
        if (selectedEventId && eventsForGrid.length > 0) {
            const event = eventsForGrid.find(e => e.id === selectedEventId);
            if (event) {
                setSelectedEvent(event);
            }
        }
    }, [selectedEventId, eventsForGrid]);

    const getWeekOfMonth = (date: Date, selectedMonth: Date): number => {
        const firstDayOfSelectedMonth = new Date(selectedMonth.getFullYear(), selectedMonth.getMonth(), 1);
        const dayOfMonth = date.getDate();
        const firstDayOfWeek = firstDayOfSelectedMonth.getDay(); // 0 = Sunday, 1 = Monday, etc.
        
        // Calculate which week of the selected month this date falls into
        const adjustedDate = dayOfMonth + firstDayOfWeek - 1; // -1 to make Monday = 0
        return Math.ceil(adjustedDate / 7);
    };

    const filteredEvents = useMemo(() => {
        let filtered = eventsForGrid;

        if (viewMode === 'month') {
            // Month view: show events for the currently viewed month
            filtered = filtered.filter(event => {
                const eventDate = dateUtils.parseLocalDate(event.eventDate);
                return eventDate.getMonth() === currentDate.getMonth() &&
                       eventDate.getFullYear() === currentDate.getFullYear();
            });
        }
        // Agenda view: show ALL events (past + future) without month restriction

        filtered = filtered.sort((a, b) => {
            const dateCompare = a.eventDate.localeCompare(b.eventDate);
            if (dateCompare !== 0) return dateCompare;
            return (a.eventOrder || 1) - (b.eventOrder || 1);
        });

        // Apply booking status filter
        if (bookingStatusFilter) {
            filtered = filtered.filter(event => event.jenisBooking === bookingStatusFilter);
        }

        // Apply waktu acara filter
        if (waktuAcaraFilter) {
            filtered = filtered.filter(event => event.waktuAcara === waktuAcaraFilter);
        }

        // Apply week filter (only for agenda view)
        if (selectedWeek && viewMode === 'agenda') {
            filtered = filtered.filter(event => {
                const eventDate = dateUtils.parseLocalDate(event.eventDate);
                return getWeekOfMonth(eventDate, currentDate) === selectedWeek;
            });
        }

        return filtered;
    }, [eventsForGrid, bookingStatusFilter, waktuAcaraFilter, selectedWeek, viewMode, currentDate]);


    const handleAddEvent = async (newDealData: Omit<DealingEntry, 'id'>) => {
        try {
            const { data: { user }, error: userError } = await supabase.auth.getUser();
            if (userError || !user) {
                console.error('User not authenticated:', userError);
                alert('User tidak terautentikasi. Silakan login kembali.');
                return;
            }

            const dealWithUser = { ...newDealData, user_id: user.id };
            console.log('Inserting deal with user_id:', dealWithUser);
            const { data, error } = await supabase.from('deals').insert([dealWithUser]).select();

            if (error) {
                console.error('Error adding event (Supabase error object):', error);
                // Show more details to the user to help debugging (non-sensitive)
                alert(`Gagal menambahkan event. ${error.message || ''} ${error.details || ''}`.trim());
                return;
            }

            if (!data || data.length === 0) {
                console.error('Insert returned no data:', data);
                alert('Gagal menambahkan event: respons kosong dari server. Periksa konsol untuk detail.');
                return;
            }

            console.log('Event berhasil disimpan:', data[0]);
            // Success: refresh list and close modal
            await fetchEvents();
            setIsAddEventModalOpen(false);
            setSelectedDate(null);
        } catch (err) {
            console.error('Unexpected error when adding event:', err);
            alert('Terjadi kesalahan saat menambahkan event. Periksa konsol untuk detail.');
        }
    };
    
    const handleDateClick = (date: Date) => {
        if (userRole === 'Admin' || userRole === 'Manager') {
            setSelectedDate(dateUtils.toLocalDateString(date));
            setIsAddEventModalOpen(true);
        }
    };
    
    const handleEventClick = (event: CalendarEventEntry) => {
        setSelectedEvent(event);
    };

    const handleEventUpdate = (updatedEvent: CalendarEventEntry) => {
        setEventsForGrid(prev => prev.map(e => e.id === updatedEvent.id ? updatedEvent : e));
        setSelectedEvent(null);
    };
    
    const handleEventDelete = (deletedEventId: number) => {
        setEventsForGrid(prev => prev.filter(e => e.id !== deletedEventId));
        setSelectedEvent(null);
    };

    const goToPreviousMonth = () => {
        setCurrentDate(prev => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
    };

    const goToNextMonth = () => {
        setCurrentDate(prev => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));
    };

    const goToToday = () => {
        setCurrentDate(new Date());
    };
    
    const monthYearFormat = new Intl.DateTimeFormat('id-ID', { year: 'numeric', month: 'long' });

    const ViewSwitcherButton: React.FC<{ isActive: boolean, onClick: () => void, children: React.ReactNode, ariaLabel: string }> = ({ isActive, onClick, children, ariaLabel }) => (
        <button 
            onClick={onClick}
            aria-label={ariaLabel}
            className={`p-2 rounded-md transition-colors ${isActive ? 'bg-[var(--color-primary-surface)] text-[var(--color-primary)]' : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-interactive)]'}`}
        >
            {children}
        </button>
    );

    const monthlyStats = useMemo(() => {
        const monthEvents = eventsForGrid.filter(event => {
            const eventDate = dateUtils.parseLocalDate(event.eventDate);
            return eventDate.getMonth() === currentDate.getMonth() &&
                   eventDate.getFullYear() === currentDate.getFullYear();
        });
        return {
            total: monthEvents.length,
            softBooking: monthEvents.filter(e => e.jenisBooking === 'Soft Booking').length,
            booking: monthEvents.filter(e => e.jenisBooking === 'Booking').length,
            waitingList: monthEvents.filter(e => e.jenisBooking === 'Waiting List').length,
            dp: monthEvents.filter(e => e.jenisBooking === 'DP').length,
            lunas: monthEvents.filter(e => e.jenisBooking === 'Lunas').length,
            waktuPagi: monthEvents.filter(e => e.waktuAcara === 'Pagi').length,
            waktuMalam: monthEvents.filter(e => e.waktuAcara === 'Malam').length,
            waktuFullDay: monthEvents.filter(e => e.waktuAcara === 'Full Day').length,
        };
    }, [eventsForGrid, currentDate]);

    const venueEventCounts = useMemo(() => {
        const monthEvents = eventsForGrid.filter(event => {
            const eventDate = dateUtils.parseLocalDate(event.eventDate);
            return eventDate.getMonth() === currentDate.getMonth() &&
                   eventDate.getFullYear() === currentDate.getFullYear();
        });
        const counts: Record<string, number> = {};
        monthEvents.forEach(event => {
            if (event.venueName) {
                counts[event.venueName] = (counts[event.venueName] || 0) + 1;
            }
        });
        return counts;
    }, [eventsForGrid, currentDate]);

    const venuePopupEvents = useMemo(() => {
        if (!selectedVenuePopup) return [];
        return eventsForGrid
            .filter(event => {
                const eventDate = dateUtils.parseLocalDate(event.eventDate);
                return event.venueName === selectedVenuePopup &&
                    eventDate.getMonth() === currentDate.getMonth() &&
                    eventDate.getFullYear() === currentDate.getFullYear();
            })
            .sort((a, b) => {
                const dateCompare = a.eventDate.localeCompare(b.eventDate);
                if (dateCompare !== 0) return dateCompare;
                return (a.eventOrder || 1) - (b.eventOrder || 1);
            });
    }, [selectedVenuePopup, eventsForGrid, currentDate]);

    const venueWeekendWarnings = useMemo(() => {
        const year = currentDate.getFullYear();
        const month = currentDate.getMonth();
        const daysInMonth = new Date(year, month + 1, 0).getDate();

        const weekends: { weekNum: number; saturday: Date; sunday: Date; satStr: string; sunStr: string | null }[] = [];
        let weekNum = 0;
        for (let day = 1; day <= daysInMonth; day++) {
            const d = new Date(year, month, day);
            if (d.getDay() === 6) {
                weekNum++;
                const sunDate = new Date(year, month, day + 1);
                const sunInMonth = sunDate.getMonth() === month;
                weekends.push({
                    weekNum,
                    saturday: d,
                    sunday: sunDate,
                    satStr: dateUtils.toLocalDateString(d),
                    sunStr: sunInMonth ? dateUtils.toLocalDateString(sunDate) : null,
                });
            }
        }

        const monthEvents = eventsForGrid.filter(e => {
            const ed = dateUtils.parseLocalDate(e.eventDate);
            return ed.getMonth() === month && ed.getFullYear() === year;
        });

        const venueNames = VENUES.map(v => v.name);
        const venueResults: {
            venueName: string;
            missing: { weekNum: number; saturday: Date; sunday: Date; satHasEvent: boolean; sunHasEvent: boolean }[];
            totalWeekends: number;
        }[] = [];

        for (const venue of venueNames) {
            const venueDates = new Set(
                monthEvents.filter(e => e.venueName === venue).map(e => e.eventDate)
            );
            const missing = weekends
                .map(w => ({
                    weekNum: w.weekNum,
                    saturday: w.saturday,
                    sunday: w.sunday,
                    satHasEvent: venueDates.has(w.satStr),
                    sunHasEvent: w.sunStr ? venueDates.has(w.sunStr) : true,
                }))
                .filter(w => !w.satHasEvent || !w.sunHasEvent);

            if (missing.length > 0) {
                venueResults.push({ venueName: venue, missing, totalWeekends: weekends.length });
            }
        }

        return { venues: venueResults, totalWeekends: weekends.length };
    }, [eventsForGrid, currentDate, VENUES]);

    const handleExportCalendarPDF = () => {
        const monthEvents = eventsForGrid.filter(event => {
            const eventDate = dateUtils.parseLocalDate(event.eventDate);
            return eventDate.getMonth() === currentDate.getMonth() &&
                   eventDate.getFullYear() === currentDate.getFullYear();
        });

        const relevantEvents = effectiveVenueName
            ? isGroupFilter && resolvedVenues
                ? monthEvents.filter(e => resolvedVenues.includes(e.venueName))
                : monthEvents.filter(e => e.venueName === effectiveVenueName)
            : monthEvents;

        if (relevantEvents.length === 0) {
            alert('Tidak ada data event untuk di-export.');
            return;
        }

        const weddingEvents = relevantEvents.filter(e => e.eventType === 'Wedding');
        const miceEvents = relevantEvents.filter(e => e.eventType !== 'Wedding');

        const doc = new jsPDF();
        const pageWidth = doc.internal.pageSize.getWidth();
        const marginX = 14;
        const monthYear = new Intl.DateTimeFormat('id-ID', { year: 'numeric', month: 'long' }).format(currentDate);
        const now = new Date();
        const timestamp = now.toLocaleDateString('id-ID', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
            + '  |  ' + now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
            + ' WIB';

        const displayLabel = isGroupFilter ? VENUE_GROUPS[effectiveVenueName]?.label : effectiveVenueName;
        const title = effectiveVenueName
            ? `Laporan Event ${displayLabel}`
            : 'Laporan Event Semua Venue';

        doc.setFontSize(15);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(30, 30, 30);
        doc.text(title, marginX, 18);

        doc.setFontSize(9);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(100, 100, 100);
        doc.text(`Periode: ${monthYear}`, marginX, 25);

        doc.setDrawColor(30, 30, 30);
        doc.setLineWidth(0.6);
        doc.line(marginX, 29, pageWidth - marginX, 29);

        doc.setFontSize(9);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(60, 60, 60);
        doc.text(`Total Event: ${relevantEvents.length}  |  Wedding: ${weddingEvents.length}  |  MICE Event: ${miceEvents.length}`, marginX, 36);

        let currentY = 41;

        const buildTableRows = (events: typeof relevantEvents) => {
            return events
                .sort((a, b) => {
                    const dateCompare = a.eventDate.localeCompare(b.eventDate);
                    if (dateCompare !== 0) return dateCompare;
                    return (a.eventOrder || 1) - (b.eventOrder || 1);
                })
                .map((event, idx) => {
                    const eventDate = dateUtils.parseLocalDate(event.eventDate);
                    const formattedDate = eventDate.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
                    const displayType = event.eventType === 'Wedding'
                        ? (event.weddingType ? `Wedding - ${event.weddingType}` : 'Wedding')
                        : 'MICE Event';
                    return [
                        String(idx + 1),
                        formattedDate,
                        event.eventName || '-',
                        event.venueName || '-',
                        displayType,
                        event.waktuAcara || '-',
                        event.paxCount > 0 ? String(event.paxCount) : '-',
                        event.jenisBooking || '-',
                        event.marketingName || '-',
                    ];
                });
        };

        const tableHead = [['No', 'Tanggal', 'Nama Client', 'Venue', 'Jenis', 'Waktu', 'Pax', 'Booking', 'Marketing']];
        const tableStyles = {
            theme: 'plain' as const,
            styles: {
                fontSize: 7.5,
                cellPadding: 2.5,
                textColor: [30, 30, 30] as [number, number, number],
                lineColor: [180, 180, 180] as [number, number, number],
                lineWidth: 0.2,
            },
            headStyles: {
                fillColor: [240, 240, 240] as [number, number, number],
                textColor: [30, 30, 30] as [number, number, number],
                fontStyle: 'bold' as const,
                fontSize: 8,
                halign: 'center' as const,
            },
            alternateRowStyles: {
                fillColor: [248, 248, 248] as [number, number, number],
            },
            columnStyles: {
                0: { halign: 'center' as const, cellWidth: 10 },
                5: { halign: 'center' as const },
                6: { halign: 'center' as const, cellWidth: 14 },
            },
            tableLineColor: [180, 180, 180] as [number, number, number],
            tableLineWidth: 0.2,
            margin: { left: marginX, right: marginX },
        };

        if (weddingEvents.length > 0) {
            doc.setFontSize(11);
            doc.setFont('helvetica', 'bold');
            doc.setTextColor(219, 39, 119);
            doc.text(`Wedding (${weddingEvents.length} event)`, marginX, currentY + 2);
            currentY += 6;

            autoTable(doc, {
                head: tableHead,
                body: buildTableRows(weddingEvents),
                startY: currentY,
                ...tableStyles,
                headStyles: {
                    ...tableStyles.headStyles,
                    fillColor: [252, 231, 243] as [number, number, number],
                    textColor: [157, 23, 77] as [number, number, number],
                },
            });

            currentY = (doc as any).lastAutoTable.finalY + 10;
        }

        if (miceEvents.length > 0) {
            if (currentY > doc.internal.pageSize.getHeight() - 60) {
                doc.addPage();
                currentY = 20;
            }

            doc.setFontSize(11);
            doc.setFont('helvetica', 'bold');
            doc.setTextColor(79, 70, 229);
            doc.text(`MICE Event (${miceEvents.length} event)`, marginX, currentY + 2);
            currentY += 6;

            autoTable(doc, {
                head: tableHead,
                body: buildTableRows(miceEvents),
                startY: currentY,
                ...tableStyles,
                headStyles: {
                    ...tableStyles.headStyles,
                    fillColor: [224, 231, 255] as [number, number, number],
                    textColor: [55, 48, 163] as [number, number, number],
                },
            });

            currentY = (doc as any).lastAutoTable.finalY + 10;
        }

        // --- Perhitungan Event Section ---
        if (currentY > doc.internal.pageSize.getHeight() - 80) {
            doc.addPage();
            currentY = 20;
        }

        doc.setFontSize(11);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(30, 30, 30);
        doc.text('Perhitungan Event', marginX, currentY + 2);
        currentY += 6;

        const dayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;
        const dayLabels: Record<string, string> = { sunday: 'Minggu', monday: 'Senin', tuesday: 'Selasa', wednesday: 'Rabu', thursday: 'Kamis', friday: 'Jumat', saturday: 'Sabtu' };

        const countByDay: Record<string, { pagi: number; malam: number; fullDay: number }> = {};
        for (const d of dayNames) {
            countByDay[d] = { pagi: 0, malam: 0, fullDay: 0 };
        }

        relevantEvents.forEach(event => {
            const eventDate = dateUtils.parseLocalDate(event.eventDate);
            const dayName = dayNames[eventDate.getDay()];
            if (event.waktuAcara === 'Pagi') countByDay[dayName].pagi++;
            else if (event.waktuAcara === 'Malam') countByDay[dayName].malam++;
            else if (event.waktuAcara === 'Full Day') countByDay[dayName].fullDay++;
        });

        const countingRows = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map(day => {
            const c = countByDay[day];
            const total = c.pagi + c.malam + c.fullDay;
            return [dayLabels[day], String(c.pagi), String(c.malam), String(c.fullDay), String(total)];
        });

        const totalPagi = Object.values(countByDay).reduce((s, c) => s + c.pagi, 0);
        const totalMalam = Object.values(countByDay).reduce((s, c) => s + c.malam, 0);
        const totalFullDay = Object.values(countByDay).reduce((s, c) => s + c.fullDay, 0);
        countingRows.push(['Total', String(totalPagi), String(totalMalam), String(totalFullDay), String(totalPagi + totalMalam + totalFullDay)]);

        autoTable(doc, {
            head: [['Hari', 'Pagi', 'Malam', 'Full Day', 'Total']],
            body: countingRows,
            startY: currentY,
            theme: 'plain',
            styles: {
                fontSize: 8,
                cellPadding: 2.5,
                textColor: [30, 30, 30],
                lineColor: [180, 180, 180],
                lineWidth: 0.2,
            },
            headStyles: {
                fillColor: [240, 240, 240],
                textColor: [30, 30, 30],
                fontStyle: 'bold',
                fontSize: 8,
                halign: 'center',
            },
            bodyStyles: {
                halign: 'center',
            },
            alternateRowStyles: {
                fillColor: [248, 248, 248],
            },
            columnStyles: {
                0: { halign: 'left' },
            },
            tableLineColor: [180, 180, 180],
            tableLineWidth: 0.2,
            margin: { left: marginX, right: marginX },
            didParseCell: (data: any) => {
                if (data.section === 'body' && data.row.index === countingRows.length - 1) {
                    data.cell.styles.fontStyle = 'bold';
                    data.cell.styles.fillColor = [230, 230, 230];
                }
            },
        });

        // --- Venue Summary ---
        currentY = (doc as any).lastAutoTable.finalY + 10;

        if (currentY > doc.internal.pageSize.getHeight() - 60) {
            doc.addPage();
            currentY = 20;
        }

        doc.setFontSize(11);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(30, 30, 30);
        doc.text('Ringkasan per Venue', marginX, currentY + 2);
        currentY += 6;

        const venueMap: Record<string, { wedding: number; mice: number; total: number }> = {};
        relevantEvents.forEach(event => {
            const vName = event.venueName || 'Lainnya';
            if (!venueMap[vName]) venueMap[vName] = { wedding: 0, mice: 0, total: 0 };
            if (event.eventType === 'Wedding') venueMap[vName].wedding++;
            else venueMap[vName].mice++;
            venueMap[vName].total++;
        });

        const venueSummaryRows = Object.entries(venueMap)
            .sort((a, b) => b[1].total - a[1].total)
            .map(([name, counts], idx) => [
                String(idx + 1), name, String(counts.wedding), String(counts.mice), String(counts.total),
            ]);

        autoTable(doc, {
            head: [['No', 'Venue', 'Wedding', 'MICE Event', 'Total']],
            body: venueSummaryRows,
            startY: currentY,
            theme: 'plain',
            styles: {
                fontSize: 8,
                cellPadding: 2.5,
                textColor: [30, 30, 30],
                lineColor: [180, 180, 180],
                lineWidth: 0.2,
            },
            headStyles: {
                fillColor: [240, 240, 240],
                textColor: [30, 30, 30],
                fontStyle: 'bold',
                fontSize: 8,
                halign: 'center',
            },
            alternateRowStyles: {
                fillColor: [248, 248, 248],
            },
            columnStyles: {
                0: { halign: 'center', cellWidth: 10 },
                2: { halign: 'center' },
                3: { halign: 'center' },
                4: { halign: 'center' },
            },
            tableLineColor: [180, 180, 180],
            tableLineWidth: 0.2,
            margin: { left: marginX, right: marginX },
        });

        // --- Footer on every page ---
        const pageCount = doc.getNumberOfPages();
        for (let i = 1; i <= pageCount; i++) {
            doc.setPage(i);
            const pageHeight = doc.internal.pageSize.getHeight();
            doc.setDrawColor(160, 160, 160);
            doc.setLineWidth(0.3);
            doc.line(marginX, pageHeight - 16, pageWidth - marginX, pageHeight - 16);
            doc.setFontSize(7);
            doc.setFont('helvetica', 'normal');
            doc.setTextColor(130, 130, 130);
            doc.text(`Dicetak: ${timestamp}`, marginX, pageHeight - 10);
            doc.text(`Halaman ${i} dari ${pageCount}`, pageWidth - marginX, pageHeight - 10, { align: 'right' });
        }

        doc.save(`laporan-event-${monthYear.replace(/\s+/g, '-').toLowerCase()}.pdf`);
    };

    const handleExportWeekendWarningsPDF = () => {
        const displayedWarnings = effectiveVenueName
            ? isGroupFilter && resolvedVenues
                ? venueWeekendWarnings.venues.filter(v => resolvedVenues.includes(v.venueName))
                : venueWeekendWarnings.venues.filter(v => v.venueName === effectiveVenueName)
            : venueWeekendWarnings.venues;

        if (displayedWarnings.length === 0) {
            alert('Tidak ada data target weekend yang belum tercapai.');
            return;
        }

        const doc = new jsPDF();
        const pageWidth = doc.internal.pageSize.getWidth();
        const marginX = 14;
        const contentW = pageWidth - 2 * marginX;
        const monthYear = new Intl.DateTimeFormat('id-ID', { year: 'numeric', month: 'long' }).format(currentDate);
        const now = new Date();
        const timestamp = now.toLocaleDateString('id-ID', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
            + '  |  ' + now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
            + ' WIB';

        const weekendDisplayLabel = isGroupFilter ? VENUE_GROUPS[effectiveVenueName]?.label : effectiveVenueName;
        const title = effectiveVenueName
            ? `Target Weekend ${weekendDisplayLabel} Belum Tercapai`
            : 'Target Weekend Venue Belum Tercapai';

        // --- Header ---
        doc.setFontSize(15);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(30, 30, 30);
        doc.text(title, marginX, 18);

        doc.setFontSize(9);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(100, 100, 100);
        doc.text(`Periode: ${monthYear}`, marginX, 25);

        doc.setDrawColor(30, 30, 30);
        doc.setLineWidth(0.6);
        doc.line(marginX, 29, pageWidth - marginX, 29);

        // --- Summary line ---
        const totalWeekends = venueWeekendWarnings.totalWeekends;
        let summaryText: string;
        if (effectiveVenueName) {
            const achieved = totalWeekends - displayedWarnings[0].missing.length;
            summaryText = `Weekend tercapai: ${achieved} dari ${totalWeekends}  |  Belum tercapai: ${displayedWarnings[0].missing.length}`;
        } else {
            const totalVenues = VENUES.length;
            const venuesNotMet = displayedWarnings.length;
            summaryText = `Total weekend: ${totalWeekends}  |  Venue tercapai: ${totalVenues - venuesNotMet} dari ${totalVenues}  |  Venue belum tercapai: ${venuesNotMet}`;
        }
        doc.setFontSize(9);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(60, 60, 60);
        doc.text(summaryText, marginX, 36);

        // --- Table ---
        const tableRows: string[][] = [];
        let rowIndex = 0;
        displayedWarnings.forEach(v => {
            const achieved = v.totalWeekends - v.missing.length;
            v.missing.forEach(w => {
                const missingParts: string[] = [];
                if (!w.satHasEvent) missingParts.push(`Sabtu ${w.saturday.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })}`);
                if (!w.sunHasEvent) missingParts.push(`Minggu ${w.sunday.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })}`);
                tableRows.push([
                    String(++rowIndex),
                    v.venueName,
                    `Weekend ${w.weekNum}`,
                    missingParts.join(' & '),
                    `${achieved}/${v.totalWeekends}`,
                ]);
            });
        });

        autoTable(doc, {
            head: [['No', 'Venue', 'Weekend', 'Hari Belum Ada Event', 'Tercapai']],
            body: tableRows,
            startY: 41,
            theme: 'plain',
            styles: {
                fontSize: 9,
                cellPadding: 3.5,
                textColor: [30, 30, 30],
                lineColor: [180, 180, 180],
                lineWidth: 0.2,
            },
            headStyles: {
                fillColor: [240, 240, 240],
                textColor: [30, 30, 30],
                fontStyle: 'bold',
                fontSize: 9,
                halign: 'center',
            },
            bodyStyles: {
                fillColor: [255, 255, 255],
            },
            alternateRowStyles: {
                fillColor: [248, 248, 248],
            },
            columnStyles: {
                0: { halign: 'center', cellWidth: 12 },
                2: { halign: 'center' },
                4: { halign: 'center', cellWidth: 24 },
            },
            tableLineColor: [180, 180, 180],
            tableLineWidth: 0.2,
            margin: { left: marginX, right: marginX },
            didParseCell: (data: any) => {
                if (data.section === 'body') {
                    data.cell.styles.lineColor = [200, 200, 200];
                    data.cell.styles.lineWidth = 0.15;
                }
            },
        });

        // --- Footer on every page ---
        const pageCount = doc.getNumberOfPages();
        for (let i = 1; i <= pageCount; i++) {
            doc.setPage(i);
            const pageHeight = doc.internal.pageSize.getHeight();

            doc.setDrawColor(160, 160, 160);
            doc.setLineWidth(0.3);
            doc.line(marginX, pageHeight - 16, pageWidth - marginX, pageHeight - 16);

            doc.setFontSize(7);
            doc.setFont('helvetica', 'normal');
            doc.setTextColor(130, 130, 130);
            doc.text(`Dicetak: ${timestamp}`, marginX, pageHeight - 10);
            doc.text(`Halaman ${i} dari ${pageCount}`, pageWidth - marginX, pageHeight - 10, { align: 'right' });
        }

        doc.save(`target-weekend-belum-tercapai-${monthYear.replace(/\s+/g, '-').toLowerCase()}.pdf`);
    };

    // Always hide DP and Lunas filters in Calendar Event view per request.
    const bookingStatuses = React.useMemo(() => {
        const base: (BookingStatus | '')[] = ['', 'DP', 'Lunas', 'Soft Booking', 'Booking', 'Waiting List'];
        return base.filter(s => s !== 'DP' && s !== 'Lunas');
    }, []);

    const statusLabels: Record<BookingStatus | '', string> = {
        '': 'Semua',
        'DP': 'DP',
        'Lunas': 'Lunas',
        'Soft Booking': 'Soft Booking',
        'Booking': 'Booking',
        'Waiting List': 'Waiting List'
    };

    // Reset week filter when month changes
    useEffect(() => {
        setSelectedWeek('');
    }, [currentDate.getMonth(), currentDate.getFullYear()]);

    return (
        <div className="fade-in">
             <div className="card p-4 sm:p-6 overflow-hidden">
                <header className="flex flex-col sm:flex-row items-center justify-between mb-4 gap-4 flex-wrap">
                    {/* Left: Title & Venue Filter */}
                    <div className="flex items-center gap-4 flex-wrap">
                        <h1 className="text-2xl font-bold text-[var(--color-text-primary)] shrink-0">
                            Kalender Event
                        </h1>
                        <select
                            value={defaultVenueValue}
                            onChange={(e) => {
                                if (!isVenueDropdownDisabled) {
                                    const newVenue = e.target.value;
                                    setActiveView({ type: 'CalendarEvent', venueName: newVenue || undefined });
                                }
                            }}
                            disabled={isVenueDropdownDisabled}
                            className="form-select py-2 pl-3 pr-9 text-sm w-full sm:w-auto"
                            aria-label="Filter berdasarkan venue"
                        >
                            {!isVenueRestricted && <option value="">Semua Venue</option>}
                            {!isVenueRestricted && Object.keys(VENUE_GROUPS).length > 0 && (
                                <optgroup label="Gabungan Brand">
                                    {Object.entries(VENUE_GROUPS).map(([key, group]) => (
                                        <option key={key} value={key}>{group.label}</option>
                                    ))}
                                </optgroup>
                            )}
                            {!isVenueRestricted && ungroupedVenues.length > 0 && <optgroup label="Venue Individual">
                                {ungroupedVenues.map(v => <option key={v.name} value={v.name}>{v.name}</option>)}
                            </optgroup>}
                            {isVenueRestricted && displayedVenues.map(v => <option key={v.name} value={v.name}>{v.name}</option>)}
                        </select>
                       
                    </div>

                     {/* Center: Navigation */}
                    <div className="flex items-center gap-2">
                        <button onClick={goToPreviousMonth} className="p-2 rounded-lg hover:bg-[var(--color-interactive)] transition-colors" aria-label="Bulan sebelumnya">
                            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 19l-7-7 7-7"></path></svg>
                        </button>
                        <button onClick={goToToday} className="px-4 py-2 text-sm font-semibold rounded-lg border border-[var(--color-border)] hover:bg-[var(--color-interactive)] transition-colors">Hari Ini</button>
                        <button onClick={goToNextMonth} className="p-2 rounded-lg hover:bg-[var(--color-interactive)] transition-colors" aria-label="Bulan berikutnya">
                            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7"></path></svg>
                        </button>
                    </div>

                    {/* Right: View Switcher & Actions */}
                    <div className="flex items-center gap-3">
                         <div className="flex items-center gap-1 bg-[var(--color-interactive)] p-1 rounded-lg">
                            <ViewSwitcherButton isActive={viewMode === 'month'} onClick={() => setViewMode('month')} ariaLabel="Tampilan Bulan">
                                <GridIcon className="w-5 h-5" />
                            </ViewSwitcherButton>
                             <ViewSwitcherButton isActive={viewMode === 'agenda'} onClick={() => setViewMode('agenda')} ariaLabel="Tampilan Agenda">
                                <ListIcon className="w-5 h-5" />
                            </ViewSwitcherButton>
                        </div>
                        <button
                            onClick={handleExportCalendarPDF}
                            className="flex items-center gap-1.5 px-3 py-2.5 text-sm font-semibold text-[var(--color-text-secondary)] bg-[var(--color-interactive)] border border-[var(--color-border)] rounded-lg hover:bg-[var(--color-interactive-hover)] transition-colors"
                        >
                            <PdfIcon className="w-4 h-4" />
                            <span className="hidden sm:inline">Export PDF</span>
                        </button>
                        {(userRole === 'Admin' || userRole === 'Manager') && (
                            <button
                                onClick={() => {
                                    setSelectedDate(dateUtils.toLocalDateString(new Date(currentDate.getFullYear(), currentDate.getMonth(), 1)));
                                    setIsAddEventModalOpen(true);
                                }}
                                className="btn-primary py-2.5 px-4 flex items-center"
                            >
                                <PlusIcon className="w-5 h-5 sm:mr-2" />
                                <span className="hidden sm:inline">Tambah Event</span>
                            </button>
                        )}
                    </div>
                </header>
                
                <div className="border-b border-[var(--color-border)] mb-4 pb-4">
                    <div className="flex items-baseline gap-3 mb-2">
                        <h3 className="text-sm font-semibold text-[var(--color-text-secondary)]">Status Booking:</h3>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        {bookingStatuses.map(status => (
                            <button
                                key={status}
                                onClick={() => setBookingStatusFilter(status)}
                                className={`px-3 py-1.5 text-xs font-semibold rounded-full transition-all duration-200 border ${
                                    bookingStatusFilter === status
                                        ? 'bg-[var(--color-primary)] text-white border-transparent shadow-md'
                                        : 'bg-transparent text-[var(--color-text-secondary)] border-[var(--color-border)] hover:bg-[var(--color-interactive)] hover:border-[var(--color-interactive-hover)]'
                                }`}
                            >
                                {statusLabels[status]}
                            </button>
                        ))}
                    </div>
                    
                    <div className="flex items-baseline gap-3 mt-4">
                        <h3 className="text-sm font-semibold text-[var(--color-text-secondary)]">Waktu Acara:</h3>
                        <div className="flex flex-wrap gap-2">
                            <button
                                onClick={() => setWaktuAcaraFilter(waktuAcaraFilter === '' ? '' : '')}
                                className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-full transition-all duration-200 border cursor-pointer ${
                                    waktuAcaraFilter === ''
                                        ? 'bg-[var(--color-primary)] text-white border-transparent shadow-md'
                                        : 'bg-transparent text-[var(--color-text-secondary)] border-[var(--color-border)] hover:bg-[var(--color-interactive)] hover:border-[var(--color-interactive-hover)]'
                                }`}
                            >
                                Semua
                            </button>
                            <button
                                onClick={() => setWaktuAcaraFilter(waktuAcaraFilter === 'Pagi' ? '' : 'Pagi')}
                                className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-full transition-all duration-200 border cursor-pointer ${
                                    waktuAcaraFilter === 'Pagi'
                                        ? 'bg-amber-500 text-white border-transparent shadow-md'
                                        : 'bg-amber-100 text-amber-700 border-amber-300 hover:bg-amber-200'
                                }`}
                            >
                                🌅 Pagi: {monthlyStats.waktuPagi}
                            </button>
                            <button
                                onClick={() => setWaktuAcaraFilter(waktuAcaraFilter === 'Malam' ? '' : 'Malam')}
                                className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-full transition-all duration-200 border cursor-pointer ${
                                    waktuAcaraFilter === 'Malam'
                                        ? 'bg-slate-900 text-white border-transparent shadow-md'
                                        : 'bg-slate-800 text-white border-slate-700 hover:bg-slate-700'
                                }`}
                            >
                                🌙 Malam: {monthlyStats.waktuMalam}
                            </button>
                            <button
                                onClick={() => setWaktuAcaraFilter(waktuAcaraFilter === 'Full Day' ? '' : 'Full Day')}
                                className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-full transition-all duration-200 border cursor-pointer ${
                                    waktuAcaraFilter === 'Full Day'
                                        ? 'bg-emerald-500 text-white border-transparent shadow-md'
                                        : 'bg-emerald-100 text-emerald-700 border-emerald-300 hover:bg-emerald-200'
                                }`}
                            >
                                ☀️ Full Day: {monthlyStats.waktuFullDay}
                            </button>
                        </div>
                    </div>

                    {viewMode === 'agenda' && (
                        <div className="flex items-baseline gap-3 mt-4">
                            <h3 className="text-sm font-semibold text-[var(--color-text-secondary)]">Filter Minggu:</h3>
                            <select
                                value={selectedWeek}
                                onChange={(e) => setSelectedWeek(e.target.value ? Number(e.target.value) : '')}
                                className="form-select py-2 pl-3 pr-9 text-sm"
                                aria-label="Filter berdasarkan minggu"
                            >
                                <option value="">Semua Minggu</option>
                                <option value={1}>Minggu 1 ({currentDate.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })})</option>
                                <option value={2}>Minggu 2 ({currentDate.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })})</option>
                                <option value={3}>Minggu 3 ({currentDate.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })})</option>
                                <option value={4}>Minggu 4 ({currentDate.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })})</option>
                            </select>
                        </div>
                    )}
                </div>


                <div className="mb-4 px-1">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-semibold text-[var(--color-text-primary)] mr-1">Total Event Bulan Ini:</span>
                        <span className="px-2.5 py-0.5 rounded-full bg-[var(--color-primary)] text-white font-bold text-xs">{monthlyStats.total}</span>
                        <span className="text-[var(--color-border)] select-none">|</span>
                        <span className="px-2.5 py-0.5 rounded-full bg-yellow-100 text-yellow-800 border border-yellow-300 font-semibold text-xs">Soft Booking: {monthlyStats.softBooking}</span>
                        <span className="px-2.5 py-0.5 rounded-full bg-green-100 text-green-800 border border-green-300 font-semibold text-xs">Booking: {monthlyStats.booking}</span>
                        <span className="px-2.5 py-0.5 rounded-full bg-gray-100 text-gray-700 border border-gray-300 font-semibold text-xs">Waiting List: {monthlyStats.waitingList}</span>
                        <span className="px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-800 border border-blue-300 font-semibold text-xs">DP: {monthlyStats.dp}</span>
                        <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 font-semibold text-xs">Lunas: {monthlyStats.lunas}</span>
                    </div>
                    {!effectiveVenueName && VENUES.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 mt-2">
                            {Object.entries(VENUE_GROUPS).map(([key, group]) => {
                                const groupCount = group.venues.reduce((sum, vn) => sum + (venueEventCounts[vn] || 0), 0);
                                const groupColor = getVenueColor(key);
                                return (
                                    <button
                                        key={key}
                                        onClick={() => setActiveView({ type: 'CalendarEvent', venueName: key })}
                                        className="flex items-center gap-1.5 text-xs text-[var(--color-text-secondary)] px-2.5 py-1.5 rounded-lg border border-violet-300 bg-violet-50 hover:bg-violet-100 hover:border-violet-400 transition-all duration-200 cursor-pointer group"
                                    >
                                        <span className="w-2.5 h-2.5 rounded-full flex-shrink-0 group-hover:scale-125 transition-transform" style={{ backgroundColor: groupColor }}></span>
                                        <span className="group-hover:text-[var(--color-text-primary)] transition-colors font-semibold">{group.label}</span>
                                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold min-w-[18px] text-center transition-transform group-hover:scale-110" style={{ backgroundColor: groupColor, color: 'white' }}>
                                            {groupCount}
                                        </span>
                                    </button>
                                );
                            })}
                            {ungroupedVenues.map(v => {
                                const count = venueEventCounts[v.name] || 0;
                                const venueColor = getVenueColor(v.name);
                                return (
                                    <button
                                        key={v.name}
                                        onClick={() => setSelectedVenuePopup(v.name)}
                                        className="flex items-center gap-1.5 text-xs text-[var(--color-text-secondary)] px-2.5 py-1.5 rounded-lg border border-[var(--color-border)] hover:bg-[var(--color-interactive)] hover:border-[var(--color-interactive-hover)] transition-all duration-200 cursor-pointer group"
                                    >
                                        <span className="w-2.5 h-2.5 rounded-full flex-shrink-0 group-hover:scale-125 transition-transform" style={{ backgroundColor: venueColor }}></span>
                                        <span className="group-hover:text-[var(--color-text-primary)] transition-colors">{v.name}</span>
                                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold min-w-[18px] text-center transition-transform group-hover:scale-110" style={{ backgroundColor: venueColor, color: 'white' }}>
                                            {count}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    )}
                </div>

                <h2 className="text-xl font-bold text-[var(--color-text-primary)] text-center mb-4">
                    {monthYearFormat.format(currentDate)}
                </h2>

                {(() => {
                    const displayedWarnings = effectiveVenueName
                        ? isGroupFilter && resolvedVenues
                            ? venueWeekendWarnings.venues.filter(v => resolvedVenues.includes(v.venueName))
                            : venueWeekendWarnings.venues.filter(v => v.venueName === effectiveVenueName)
                        : venueWeekendWarnings.venues;
                    if (displayedWarnings.length === 0) return null;
                    const isAllVenues = !effectiveVenueName;
                    const totalVenueCount = isAllVenues ? VENUES.length : isGroupFilter ? resolvedVenues!.length : 1;
                    const warningLabel = isGroupFilter ? VENUE_GROUPS[effectiveVenueName]?.label : effectiveVenueName;
                    return (
                        <div className="mb-4 p-4 rounded-xl border border-amber-400 bg-amber-50 dark:bg-amber-900/20 dark:border-amber-600">
                            <div className="flex items-start gap-3">
                                <WarningIcon className="w-6 h-6 text-amber-500 flex-shrink-0 mt-0.5" />
                                <div className="flex-1">
                                    <div className="flex items-center justify-between mb-1">
                                        <h3 className="font-bold text-amber-800 dark:text-amber-300 text-sm">
                                            {isAllVenues
                                                ? 'Target Weekend Venue Belum Tercapai'
                                                : `Target Weekend ${warningLabel} Belum Tercapai`}
                                        </h3>
                                        <button
                                            onClick={handleExportWeekendWarningsPDF}
                                            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-200/60 dark:bg-amber-800/40 border border-amber-400 dark:border-amber-600 rounded-lg hover:bg-amber-300/60 dark:hover:bg-amber-700/40 transition-colors"
                                        >
                                            <PdfIcon className="w-4 h-4" />
                                            Export PDF
                                        </button>
                                    </div>
                                    <p className="text-xs text-amber-700 dark:text-amber-400 mb-3">
                                        {isAllVenues
                                            ? 'Setiap venue harus memiliki minimal 1 event di hari Sabtu dan 1 event di hari Minggu setiap weekend.'
                                            : `${warningLabel} harus memiliki minimal 1 event di hari Sabtu dan 1 event di hari Minggu setiap weekend.`}
                                    </p>
                                    <div className="space-y-3 max-h-64 overflow-y-auto pr-1">
                                        {displayedWarnings.map(v => {
                                            const venueColor = getVenueColor(v.venueName);
                                            const achieved = v.totalWeekends - v.missing.length;
                                            return (
                                                <div key={v.venueName} className="border border-amber-300 dark:border-amber-600 rounded-lg p-3 bg-amber-100/50 dark:bg-amber-900/30">
                                                    <div className="flex items-center justify-between mb-1.5">
                                                        <div className="flex items-center gap-2">
                                                            <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: venueColor }} />
                                                            <span className="font-bold text-xs text-amber-900 dark:text-amber-200">{v.venueName}</span>
                                                        </div>
                                                        <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                                                            v.missing.length <= 1
                                                                ? 'bg-amber-200 text-amber-800'
                                                                : 'bg-red-100 text-red-800'
                                                        }`}>
                                                            {achieved}/{v.totalWeekends} tercapai
                                                        </span>
                                                    </div>
                                                    <div className="space-y-1">
                                                        {v.missing.map(w => {
                                                            const satFormatted = w.saturday.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
                                                            const sunFormatted = w.sunday.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
                                                            const missingParts: string[] = [];
                                                            if (!w.satHasEvent) missingParts.push(`Sabtu ${satFormatted}`);
                                                            if (!w.sunHasEvent) missingParts.push(`Minggu ${sunFormatted}`);
                                                            return (
                                                                <div key={w.weekNum} className="flex items-center gap-2 text-xs">
                                                                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 flex-shrink-0" />
                                                                    <span className="text-amber-800 dark:text-amber-300">
                                                                        <span className="font-semibold">Weekend {w.weekNum}:</span> Belum ada event di {missingParts.join(' & ')}
                                                                    </span>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                    <div className="mt-3 pt-3 border-t border-amber-300 dark:border-amber-600 flex items-center gap-4 text-xs">
                                        <span className="text-amber-800 dark:text-amber-300 font-semibold">
                                            {isAllVenues || isGroupFilter
                                                ? `Summary: ${displayedWarnings.length} dari ${totalVenueCount} venue belum mencapai target weekend`
                                                : `Summary: ${venueWeekendWarnings.totalWeekends - displayedWarnings[0].missing.length}/${venueWeekendWarnings.totalWeekends} weekend tercapai`}
                                        </span>
                                        <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                                            isAllVenues || isGroupFilter
                                                ? displayedWarnings.length <= 2
                                                    ? 'bg-amber-200 text-amber-800'
                                                    : displayedWarnings.length <= 5
                                                    ? 'bg-orange-200 text-orange-800'
                                                    : 'bg-red-100 text-red-800'
                                                : displayedWarnings[0].missing.length <= 1
                                                    ? 'bg-amber-200 text-amber-800'
                                                    : 'bg-red-100 text-red-800'
                                        }`}>
                                            {isAllVenues || isGroupFilter
                                                ? `${totalVenueCount - displayedWarnings.length}/${totalVenueCount} venue OK`
                                                : `${displayedWarnings[0].missing.length} weekend belum tercapai`}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    );
                })()}

                {isLoading ? (
                    <div className="flex justify-center items-center h-96">
                        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[var(--color-primary)] mx-auto"></div>
                        <p className="ml-4 text-[var(--color-text-secondary)]">Memuat data event...</p>
                    </div>
                ) : (
                    viewMode === 'month' ? (
                        <CalendarGrid 
                            currentDate={currentDate}
                            events={filteredEvents}
                            onDateClick={handleDateClick}
                            onEventClick={handleEventClick}
                        />
                    ) : (
                        <AgendaView
                            currentDate={currentDate}
                            events={filteredEvents}
                            onEventClick={handleEventClick}
                        />
                    )
                )}
            </div>

             <AddEventModal 
                isOpen={isAddEventModalOpen}
                onClose={() => {
                    setIsAddEventModalOpen(false);
                    setSelectedDate(null);
                }}
                onSave={handleAddEvent}
                selectedDate={selectedDate}
                venueName={effectiveVenueName || undefined}
                userRole={userRole}
                assignedVenue={assignedVenue}
            />
            {selectedEvent && (
                <EventDetailModal
                    event={selectedEvent}
                    onClose={() => setSelectedEvent(null)}
                    onUpdate={handleEventUpdate}
                    onDelete={handleEventDelete}
                    userRole={userRole}
                    assignedVenue={assignedVenue}
                />
            )}

            {selectedVenuePopup && (
                <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-[51] fade-in" onClick={() => setSelectedVenuePopup(null)}>
                    <div className="bg-[var(--color-surface)] rounded-2xl shadow-xl max-w-lg w-full relative border border-[var(--color-border)]" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between p-5 border-b border-[var(--color-border)]">
                            <div className="flex items-center gap-3">
                                <span className="w-3.5 h-3.5 rounded-full flex-shrink-0" style={{ backgroundColor: getVenueColor(selectedVenuePopup) }}></span>
                                <div>
                                    <h3 className="text-lg font-bold text-[var(--color-text-primary)]">{selectedVenuePopup}</h3>
                                    <p className="text-sm text-[var(--color-text-secondary)]">
                                        {venuePopupEvents.length} event di {monthYearFormat.format(currentDate)}
                                    </p>
                                </div>
                            </div>
                            <button onClick={() => setSelectedVenuePopup(null)} className="text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] p-2 rounded-full hover:bg-gray-100 transition-colors">
                                <CloseIcon className="w-5 h-5" />
                            </button>
                        </div>

                        <div className="max-h-96 overflow-y-auto p-4">
                            {venuePopupEvents.length === 0 ? (
                                <p className="text-center text-[var(--color-text-secondary)] py-8 text-sm">
                                    Tidak ada event untuk venue ini di bulan ini.
                                </p>
                            ) : (
                                <div className="space-y-2">
                                    {venuePopupEvents.map(event => {
                                        const eventDate = dateUtils.parseLocalDate(event.eventDate);
                                        const formattedDate = eventDate.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short' });
                                        const statusBorder = event.jenisBooking === 'Booking' || event.jenisBooking === 'Lunas'
                                            ? 'border-green-500'
                                            : event.jenisBooking === 'Waiting List'
                                            ? 'border-gray-500'
                                            : 'border-yellow-500';
                                        const waktuBg = event.waktuAcara === 'Pagi' ? 'bg-amber-100/70'
                                            : event.waktuAcara === 'Malam' ? 'bg-slate-300'
                                            : event.waktuAcara === 'Full Day' ? 'bg-emerald-100/70'
                                            : 'bg-gray-50';
                                        return (
                                            <button
                                                key={event.id}
                                                onClick={() => {
                                                    setSelectedVenuePopup(null);
                                                    handleEventClick(event);
                                                }}
                                                className={`w-full text-left p-3 rounded-lg border-l-4 transition-colors hover:bg-opacity-30 ${statusBorder} ${waktuBg}`}
                                            >
                                                <div className="flex items-center justify-between">
                                                    <p className="font-semibold text-sm truncate flex-1">{event.eventOrder || 1}. {event.eventName}</p>
                                                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--color-interactive)] text-[var(--color-text-secondary)] ml-2 flex-shrink-0">
                                                        {event.jenisBooking}
                                                    </span>
                                                </div>
                                                <div className="flex items-center gap-3 mt-1 text-xs text-[var(--color-text-secondary)]">
                                                    <span>{formattedDate}</span>
                                                    {event.waktuAcara && (
                                                        <span className={`px-1.5 py-0.5 text-[10px] font-semibold rounded-full ${
                                                            event.waktuAcara === 'Pagi' ? 'bg-amber-100 text-amber-700' :
                                                            event.waktuAcara === 'Malam' ? 'bg-slate-800 text-white' :
                                                            event.waktuAcara === 'Full Day' ? 'bg-emerald-100 text-emerald-700' :
                                                            'bg-gray-100 text-gray-700'
                                                        }`}>
                                                            {event.waktuAcara}
                                                        </span>
                                                    )}
                                                    {event.paxCount > 0 && <span>· {event.paxCount} pax</span>}
                                                    {event.marketingName && <span>· {event.marketingName}</span>}
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        <div className="p-4 border-t border-[var(--color-border)]">
                            <button
                                onClick={() => {
                                    setSelectedVenuePopup(null);
                                    setActiveView({ type: 'CalendarEvent', venueName: selectedVenuePopup });
                                }}
                                className="w-full py-2.5 px-4 text-sm font-semibold rounded-lg bg-[var(--color-primary)] text-white hover:bg-[var(--color-primary-hover)] transition-colors"
                            >
                                Lihat Kalender {selectedVenuePopup}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default CalendarEventView;
