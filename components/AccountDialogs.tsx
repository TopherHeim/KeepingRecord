import React, { useState } from 'react';
import type { RequestConfirmation } from '../Hooks/useConfirmation';
import type { useSession } from '../Hooks/useSession';
import type { useShelves } from '../Hooks/useShelves';
import type { Toast } from '../Hooks/useToast';
import { deleteAccount, saveProfileFields, signOut } from '../services/account';
import { claimUsername, type UsernameResult } from '../services/username';
import type { User } from '../types';
import AvatarPicker from './AvatarPicker';
import DiscogsImportModal from './DiscogsImportModal';
import ResetPasswordModal from './ResetPasswordModal';
import SettingsScreen from './SettingsScreen';
import ShareSheet from './ShareSheet';

export type AccountDialog = 'settings' | 'password' | 'avatar';
type Panel = 'password' | 'avatar' | 'share' | 'import';

interface Props {
    start: AccountDialog;
    session: ReturnType<typeof useSession>;
    shelves: Pick<ReturnType<typeof useShelves>, 'home' | 'ownedCollection'>;
    confirm: RequestConfirmation;
    toast: Toast;
    onClose: () => void;
}

export default function AccountDialogs({ start, session, shelves, confirm, toast, onClose }: Props) {
    const { profile, userId, email, patchProfile } = session;
    const { home, ownedCollection } = shelves;
    const [panel, setPanel] = useState<Panel | null>(start === 'settings' ? null : start);
    // Avatar editing and password recovery can also open without Settings.
    const back = () => start === 'settings' ? setPanel(null) : onClose();

    const openShelfPanel = (next: 'share' | 'import') => {
        if (home.failed || home.isLoading) {
            toast.error(next === 'share' ? 'Load your collection before sharing.' : 'Load your collection before importing.');
            return;
        }
        setPanel(next);
    };

    const saveAvatar = async (avatar_icon: string) => {
        if (!userId) return;
        try {
            await saveProfileFields(userId, { avatar_icon });
            patchProfile({ avatar_icon });
            back();
            toast.success('Avatar updated!');
        } catch {
            toast.error('Failed to save avatar.');
        }
    };

    const savePreferences = async (patch: Partial<User>) => {
        if (!userId || !profile) return;
        const previous = Object.fromEntries(Object.keys(patch).map(key => [key, profile[key as keyof User]]));
        patchProfile(patch);
        try {
            await saveProfileFields(userId, patch);
        } catch {
            patchProfile(previous);
            toast.error('Failed to save settings.');
        }
    };

    const rename = async (username: string): Promise<UsernameResult> => {
        if (!userId) return 'error';
        const result = await claimUsername(username, userId);
        if (result === 'error') toast.error('Failed to update username. Please try again.');
        if (result === 'ok') {
            patchProfile({ username });
            toast.success(`Username changed to ${username}!`);
        }
        return result;
    };

    const logout = () => {
        onClose();
        confirm({
            title: 'Log Out',
            message: 'Are you sure you want to log out?',
            confirmLabel: 'Log Out',
            onConfirm: async () => {
                try {
                    await signOut();
                    toast.info("You've been logged out.");
                } catch {
                    toast.error('Could not log out. Please try again.');
                }
            },
        });
    };

    const removeAccount = () => {
        if (!userId) return;
        confirm({
            title: 'Delete Account',
            message: "This permanently deletes your account and every record in your collection. This can't be undone.",
            confirmLabel: 'Delete Forever',
            danger: true,
            onConfirm: async () => {
                try {
                    await deleteAccount(userId);
                } catch {
                    toast.error('Could not delete account. Please try again.');
                    return;
                }
                onClose();
                try {
                    await signOut();
                    toast.info('Your account has been deleted.');
                } catch {
                    toast.error('Account deleted. Please sign out of this device.');
                }
            },
        });
    };

    const refreshAfterImport = () => {
        onClose();
        home.reload();
    };

    return (
        <>
            {start === 'settings' && profile && (
                <SettingsScreen
                    user={profile}
                    email={email}
                    recordCount={ownedCollection.length}
                    onClose={onClose}
                    onOpenShare={() => openShelfPanel('share')}
                    onEditAvatar={() => setPanel('avatar')}
                    onChangePassword={() => setPanel('password')}
                    onUpdatePrefs={savePreferences}
                    onChangeUsername={rename}
                    onDeleteAccount={removeAccount}
                    onImportDiscogs={() => openShelfPanel('import')}
                    onLogout={logout}
                />
            )}
            {panel === 'share' && profile && (
                <ShareSheet
                    user={profile}
                    records={ownedCollection}
                    onClose={back}
                    onToggleLive={() => savePreferences({ is_public: profile.is_public === false })}
                />
            )}
            {panel === 'avatar' && (
                <AvatarPicker
                    currentSeed={profile?.avatar_icon || profile?.username || 'vinyl-fan'}
                    onClose={back}
                    onSave={saveAvatar}
                />
            )}
            {panel === 'import' && userId && !home.isLoading && !home.failed && (
                <DiscogsImportModal
                    records={home.records}
                    userId={userId}
                    onClose={refresh => refresh ? refreshAfterImport() : back()}
                    onImported={count => {
                        toast.success(`Imported ${count} record${count === 1 ? '' : 's'}!`);
                        refreshAfterImport();
                    }}
                />
            )}
            {panel === 'password' && (
                <ResetPasswordModal
                    onClose={back}
                    onSuccess={() => {
                        back();
                        toast.success('Password updated!');
                    }}
                />
            )}
        </>
    );
}
