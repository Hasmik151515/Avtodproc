const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');

initializeApp();

function expirationTime(creationTime) {
    const created = new Date(creationTime);
    const day = created.getUTCDate();
    created.setUTCDate(1);
    created.setUTCMonth(created.getUTCMonth() + 1);
    const lastDay = new Date(Date.UTC(
        created.getUTCFullYear(), created.getUTCMonth() + 1, 0
    )).getUTCDate();
    created.setUTCDate(Math.min(day, lastDay));
    return created.getTime();
}

async function removeAccount(uid) {
    const db = getFirestore();
    await db.recursiveDelete(db.collection('users').doc(uid));
    await getAuth().deleteUser(uid);
}

exports.expireOwnAccount = onCall(async request => {
    if (!request.auth) {
        throw new HttpsError('unauthenticated', 'Մուտք գործեք հաշիվ։');
    }

    const user = await getAuth().getUser(request.auth.uid);
    if (Date.now() < expirationTime(user.metadata.creationTime)) {
        throw new HttpsError('failed-precondition', 'Հաշվի ժամկետը դեռ չի լրացել։');
    }

    await removeAccount(user.uid);
    return { deleted: true };
});

exports.deleteExpiredAccounts = onSchedule('every 24 hours', async () => {
    let pageToken;
    const now = Date.now();

    do {
        const page = await getAuth().listUsers(1000, pageToken);
        for (const user of page.users) {
            if (now < expirationTime(user.metadata.creationTime)) continue;
            try {
                await removeAccount(user.uid);
            } catch (error) {
                if (error.code !== 'auth/user-not-found') {
                    console.error(`Could not delete expired account ${user.uid}:`, error);
                }
            }
        }
        pageToken = page.pageToken;
    } while (pageToken);
});
