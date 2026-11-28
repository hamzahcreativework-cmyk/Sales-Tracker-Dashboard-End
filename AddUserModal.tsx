import React, { useState } from 'react';
import { ManagedUser, UserRole } from './types';
import { CloseIcon } from './Icons';
import { useVenues } from './VenueContext';
import { serializeAssignedVenues } from './venueAccess';

interface AddUserModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSave: (user: { name: string, email: string, password: string, role: UserRole, assigned_venue: string }) => void;
    isSaving: boolean;
}

const AddUserModal: React.FC<AddUserModalProps> = ({ isOpen, onClose, onSave, isSaving }) => {
    const { venues: VENUES } = useVenues();
    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [role, setRole] = useState<UserRole>('User');
    const [selectedVenues, setSelectedVenues] = useState<string[]>([]);

    if (!isOpen) return null;

    const toggleVenue = (venueName: string) => {
        setSelectedVenues(prev =>
            prev.includes(venueName)
                ? prev.filter(v => v !== venueName)
                : [...prev, venueName]
        );
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (name.trim() === '' || email.trim() === '' || password.trim() === '') {
            alert('Nama, Email, dan Password harus diisi.');
            return;
        }
         if (password.length < 6) {
            alert('Password minimal harus 6 karakter.');
            return;
        }

        onSave({ name, email, password, role, assigned_venue: serializeAssignedVenues(selectedVenues) });
    };

    const handleClose = () => {
        if (isSaving) return;
        setName('');
        setEmail('');
        setPassword('');
        setRole('User');
        setSelectedVenues([]);
        onClose();
    }

    return (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50 fade-in">
            <div className="bg-[var(--color-surface)] rounded-2xl shadow-xl max-w-md w-full p-6 sm:p-8 relative border border-[var(--color-border)]">
                <div className="flex justify-between items-start mb-6">
                    <div>
                        <h2 className="text-2xl font-bold text-[var(--color-text-primary)]">Tambah User Baru</h2>
                    </div>
                    <button onClick={handleClose} className="text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] p-2 rounded-full hover:bg-gray-100 transition-colors">
                        <CloseIcon className="w-6 h-6" />
                    </button>
                </div>
                
                <form onSubmit={handleSubmit}>
                    <div className="space-y-4">
                        <div>
                            <label htmlFor="userName" className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1">Nama Lengkap</label>
                            <input
                                type="text"
                                id="userName"
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                className="w-full px-3 py-2 form-input"
                                placeholder="Masukkan nama lengkap"
                                required
                            />
                        </div>
                        <div>
                            <label htmlFor="userEmail" className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1">Email</label>
                            <input
                                type="email"
                                id="userEmail"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                className="w-full px-3 py-2 form-input"
                                placeholder="user@example.com"
                                required
                            />
                        </div>
                         <div>
                            <label htmlFor="userPassword" className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1">Password</label>
                            <input
                                type="password"
                                id="userPassword"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                className="w-full px-3 py-2 form-input"
                                placeholder="Minimal 6 karakter"
                                required
                            />
                        </div>
                        <div>
                            <label htmlFor="userRole" className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1">Role</label>
                            <select
                                id="userRole"
                                value={role}
                                onChange={(e) => setRole(e.target.value as UserRole)}
                                className="w-full px-3 py-2 form-select"
                            >
                                <option value="User">User (Hanya Lihat)</option>
                                <option value="Viewer">Viewer (Read-Only)</option>
                                <option value="Manager">Manager (Edit & Tambah)</option>
                                <option value="Admin">Admin (Full Access)</option>
                                <option value="Direktor">Direktor</option>
                                <option value="IT">IT</option>
                            </select>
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
                            {isSaving ? 'Menyimpan...' : 'Simpan User'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};

export default AddUserModal;


