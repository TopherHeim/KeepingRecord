import React, { useState } from 'react';
import AccountDialogs, { type AccountDialog } from './components/AccountDialogs';
import AddRecordModal from './components/AddRecordModal';
import BarcodeScanner from './components/BarcodeScanner';
import BottomNav from './components/BottomNav';
import ConfirmModal from './components/ConfirmModal';
import DiscoveryCrate from './components/DiscoveryCrate';
import FriendsView from './components/FriendsView';
import Header from './components/Header';
import LoginModal from './components/LoginModal';
import RecordModal from './components/RecordModal';
import StatsView from './components/StatsView';
import TileView from './components/TileView';
import Toast from './components/Toast';
import VinylShowcase from './components/VinylShowcase';
import VisitorBanner from './components/VisitorBanner';
import { useBarcodeScan } from './Hooks/useBarcodeScan';
import { useConfirmation } from './Hooks/useConfirmation';
import { useIdleShowcase, useShakeToPlay } from './Hooks/usePlayback';
import { useRecordActions } from './Hooks/useRecordActions';
import { useSession } from './Hooks/useSession';
import { useShelves } from './Hooks/useShelves';
import { useToast } from './Hooks/useToast';
import { Tab, type Album, type User } from './types';

export const App: React.FC = () => {
    // A late opening preference should never undo the user's navigation.
    const [chosenTab, setActiveTab] = useState<Tab | null>(null);
    const activeTab = chosenTab ?? Tab.TILES;
    const [selectedUser, setSelectedUser] = useState<User | null>(null);
    const [editor, setEditor] = useState<Album | 'add' | null>(null);
    const [playingRecord, setPlayingRecord] = useState<Album | null>(null);
    const [accountDialog, setAccountDialog] = useState<AccountDialog | null>(null);
    const [login, setLogin] = useState<'login' | 'signup' | null>(null);
    const { toasts, removeToast, toast } = useToast();
    const { confirmation, request, dismiss, accept } = useConfirmation();

    const session = useSession({
        onOpeningTab: tab => setActiveTab(current => current ?? tab),
        onRecovery: () => setAccountDialog('password'),
        onAccountChange: () => {
            setSelectedUser(null);
            setAccountDialog(null);
            setEditor(null);
            setPlayingRecord(null);
            scanner.close();
            dismiss();
        },
    });
    const { userId, profile } = session;
    const shelves = useShelves(session.ready, userId, selectedUser);
    const actions = useRecordActions(userId, shelves.home, toast, request);
    const scanner = useBarcodeScan(actions.add, toast);

    const showcase = activeTab === Tab.SHOWCASE;
    const overlayOpen = !!(accountDialog || editor || playingRecord || scanner.isOpen || confirmation || login);
    const canPlay = !overlayOpen && !shelves.loading && !shelves.failed && !showcase;
    const requestMotionPermission = useShakeToPlay(
        canPlay && (!profile || !!profile.pref_shake), shelves.collection, setPlayingRecord,
    );
    useIdleShowcase(canPlay && profile?.pref_showcase !== false, profile?.pref_idle_delay ?? 60,
        () => setActiveTab(Tab.SHOWCASE));

    const navigate = (tab: Tab) => {
        setActiveTab(tab);
        void requestMotionPermission();
    };
    const openLogin = () => setLogin('login');
    const wishlist = activeTab === Tab.WISHLIST;
    const destination = wishlist ? 'wishlist' : 'collection';

    function renderTab() {
        if (showcase) {
            return <VinylShowcase albums={shelves.collection} onExit={() => setActiveTab(Tab.TILES)} />;
        }
        if (shelves.loading) {
            return (
                <div className="flex h-64 items-center justify-center text-[#5e3f28]">
                    <p className="animate-pulse font-bold text-xl">Opening Collection...</p>
                </div>
            );
        }
        if (shelves.failed) {
            return (
                <div role="alert" className="py-16 text-center text-[#5e3f28]">
                    <p>Couldn't load the collection.</p>
                    {shelves.homeId && <button className="p-3 underline" onClick={shelves.retry}>Try again</button>}
                    {shelves.visiting && (
                        <button className="p-3 underline" onClick={() => setSelectedUser(null)}>
                            Back to my collection
                        </button>
                    )}
                </div>
            );
        }
        if (activeTab === Tab.STATS) return <StatsView records={shelves.collection} />;
        if (activeTab === Tab.EXPLORE) {
            return (
                <FriendsView
                    key={shelves.homeId}
                    ownedCollection={shelves.ownedCollection}
                    currentUser={profile}
                    userId={userId || undefined}
                    onSelectUser={user => {
                        setSelectedUser(user);
                        setActiveTab(Tab.TILES);
                    }}
                    onUpdateAvatar={() => setAccountDialog('avatar')}
                    onLoginClick={openLogin}
                />
            );
        }

        return (
            <>
                {!wishlist && !userId && (
                    <VisitorBanner onSignUp={() => {
                        setLogin('signup');
                        void requestMotionPermission();
                    }} />
                )}
                <TileView
                    key={activeTab}
                    records={wishlist ? shelves.wishlist : shelves.collection}
                    title={`${shelves.ownerLabel} ${wishlist ? 'Wishlist' : 'Collection'}`}
                    meta={wishlist ? shelves.wishlistMeta : shelves.collectionMeta}
                    isAdmin={shelves.isAdmin}
                    userId={userId}
                    viewingUserId={shelves.viewingUserId}
                    onLoginClick={openLogin}
                    onAddClick={() => setEditor('add')}
                    onDelete={actions.remove}
                    onRecordClick={setPlayingRecord}
                    onEdit={setEditor}
                    onScanClick={() => scanner.open(destination)}
                    onMoveToCollection={wishlist ? actions.moveToCollection : undefined}
                    afterGridContent={wishlist && (
                        <DiscoveryCrate
                            ownedAlbums={shelves.collection}
                            onAddToWishlist={actions.add}
                            userId={userId}
                            viewingUserId={shelves.viewingUserId}
                        />
                    )}
                />
            </>
        );
    }

    return (
        <div className="min-h-screen bg-[#d6cbb8] flex flex-col">
            {!showcase && (
                <Header
                    activeTab={activeTab}
                    setActiveTab={navigate}
                    isLoggedIn={!!userId}
                    currentUser={profile}
                    onOpenSettings={() => setAccountDialog('settings')}
                    onLoginClick={() => {
                        openLogin();
                        void requestMotionPermission();
                    }}
                />
            )}
            <main className={showcase ? 'flex-grow' : 'flex-grow pb-24 md:pb-0'}>
                {renderTab()}
            </main>
            {!showcase && <BottomNav activeTab={activeTab} setActiveTab={navigate} />}

            {accountDialog && (
                <AccountDialogs
                    key={accountDialog}
                    start={accountDialog}
                    session={session}
                    shelves={shelves}
                    confirm={request}
                    toast={toast}
                    onClose={() => setAccountDialog(null)}
                />
            )}
            {editor && (
                <AddRecordModal
                    isOpen
                    onClose={() => setEditor(null)}
                    onSave={actions.add}
                    editingRecord={editor === 'add' ? null : editor}
                    onUpdate={actions.update}
                    defaultStatus={destination}
                />
            )}
            {playingRecord && (
                <RecordModal
                    key={playingRecord.id}
                    album={playingRecord}
                    userId={userId}
                    onClose={() => setPlayingRecord(null)}
                    onLoginClick={() => {
                        setPlayingRecord(null);
                        openLogin();
                    }}
                />
            )}
            {scanner.isOpen && <BarcodeScanner onScan={scanner.onScan} onClose={scanner.close} />}
            {login && (
                <LoginModal
                    initialSignUp={login === 'signup'}
                    onClose={() => setLogin(null)}
                    onLogin={user => {
                        session.acceptLogin(user);
                        setLogin(null);
                        toast.success(`Welcome back, ${user.username}!`);
                    }}
                />
            )}
            {confirmation && (
                <ConfirmModal {...confirmation} isOpen onConfirm={accept} onCancel={dismiss} />
            )}
            <Toast toasts={toasts} onRemove={removeToast} />
        </div>
    );
};
