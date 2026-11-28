import React, { useState, useEffect } from 'react';
import { ManagedUser, UserRole } from './types';
import { CloseIcon } from './Icons';
import type { User } from '@supabase/supabase-js';
import { useVenues } from './VenueContext';
import { parseAssignedVenues, serializeAssignedVenues } from './venueAccess';


interface EditUserModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSave: (user: { id: string; name: string; role: UserRole; assigned_venue: string | null; }) => void;
    user: ManagedUser | null;
    isSaving: boolean;
    currentUser: User | null;
}

const EditUserModal: React.FC<EditUserModalProps> = ({ isOpen, onClose, onSave, user, isSaving, currentUser }) => {
    const { venues: VENUES } = useVenues();
    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [role, setRole] = useState<UserRole>('User');
    const [selectedVenues, setSelectedVenues] = useState<string[]>([]);

    useEffect(() => {
        if (user) {
            setName(user.name);
            setEmail(user.email);
            setRole(user.role);
            setSelectedVenues(parseAssignedVenues(user.assigned_venue));
        }
    }, [user]);

    if (!isOpen || !user) return null;

    const toggleVenue = (venueName: string) => {
        setSelectedVenues(prev =>
            prev.includes(venueName)
                ? prev.filter(v => v !== venueName)
                : [...prev, venueName]
        );
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (name.trim() === '') {
            alert('Nama harus diisi.');
            return;
        }

        const serialized = serializeAssignedVenues(selectedVenues);
        onSave({ id: user.id, name, role, assigned_venue: serialized || null });
    };
    
    const handleClose = () => {
        if (isSaving) return;
        onClose();
    }
    
    const isEditingSelf = currentUser?.id === user.id;

    return (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50 fade-in">
            <div className="bg-[var(--color-surface)] rounded-2xl shadow-xl max-w-md w-full p-6 sm:p-8 relative border border-[var(--color-border)]">
                <div className="flex justify-between items-start mb-6">
                    <div>
                        <h2 className="text-2xl font-bold text-[var(--color-text-primary)]">Edit User</h2>
                        <p className="text-md text-[var(--color-text-secondary)]">{user.name}</p>
                    </div>
                    <button onClick={handleClose} className="text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] p-2 rounded-full hover:bg-gray-100 transition-colors">
                        <CloseIcon className="w-6 h-6" />
                    </button>
                </div>
                
                <form onSubmit={handleSubmit}>
                    <div className="space-y-4">
                        <div>
                            <label htmlFor="editUserName" className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1">Nama Lengkap</label>
                            <input
                                type="text"
                                id="editUserName"
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                className="w-full px-3 py-2 form-input"
                                placeholder="Masukkan nama lengkap"
                                required
                            />
                        </div>
                        <div>
                            <label htmlFor="editUserEmail" className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1">Email</label>
                            <input
                                type="email"
                                id="editUserEmail"
                                value={email}
                                readOnly
                                className="w-full px-3 py-2 form-input bg-slate-100/10 cursor-not-allowed"
                                title="Email tidak dapat diubah."
                            />
                        </div>
                        <div>
                            <label htmlFor="editUserRole" className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1">Role</label>
                            <select
                                id="editUserRole"
                                value={role}
                                onChange={(e) => setRole(e.target.value as UserRole)}
                                className="w-full px-3 py-2 form-select disabled:opacity-50 disabled:cursor-not-allowed"
                                disabled={isEditingSelf}
                                title={isEditingSelf ? "Anda tidak dapat mengubah role Anda sendiri." : "Pilih role"}
                            >
                                <option value="User">User (Hanya Lihat)</option>
                                <option value="Viewer">Viewer (Read-Only)</option>
                                <option value="Manager">Manager (Edit & Tambah)</option>
                                <option value="Admin">Admin (Full Access)</option>
                                <option value="Direktor">Direktor</option>
                                <option value="IT">IT</option>
                            </select>
                             {isEditingSelf && <p className="text-xs text-[var(--color-text-secondary)] mt-1">Anda tidak dapat mengubah role Anda sendiri.</p>}
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1">Tetapkan Venue</label>
                            <div className="max-h-48 overflow-y-auto border border-[var(--color-border)] rounded-xl p-2 space-y-1">
                                {VENUES.map(venue => (
                                    <label key={venue.name} className="flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-gray-500/10 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={selectedVenues.includes(venue.name)}
                                            onChange={() => toggleVenue(venue.name)}
                                            className="form-checkbox"
                                        />
                                        <span className="text-sm text-[var(--color-text-primary)]">{venue.name}</span>
                                    </label>
                                ))}
                            </div>
                            <p className="text-xs text-gray-500 mt-1">
                                {selectedVenues.length === 0
                                    ? 'Tidak ada venue dipilih = Semua Venue (Akses Penuh).'
                                    : `Dibatasi ke ${selectedVenues.length} venue terpilih.`}
                                {' '}Kosongkan pilihan untuk akses semua venue, atau pilih satu/lebih untuk membatasi akses.
                            </p>
                            <p className="text-xs text-gray-500 mt-1">Venue restriction berlaku untuk role 'User' (read-only) dan 'Manager' (bisa edit di venue tsb).</p>
                        </div>
                    </div>
                    
                    <div className="flex space-x-4 mt-8">
                        <button 
                            type="button" 
                            onClick={handleClose} 
                            className="flex-1 px-4 py-2.5 border border-[var(--color-border)] text-[var(--color-text-secondary)] rounded-xl hover:bg-gray-50 font-semibold transition-colors disabled:opacity-50"
                            disabled={isSaving}
                        >
                            Batal
                        </button>
                        <button 
                            type="submit" 
                            className="flex-1 px-4 py-2.5 btn-primary disabled:opacity-50"
                            disabled={isSaving}
                        >
                            {isSaving ? 'Menyimpan...' : 'Update User'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};

export default EditUserModal;
