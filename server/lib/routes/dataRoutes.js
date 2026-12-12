import fs from 'fs/promises';
import path from 'path';
import { createIconUpload } from '../iconUpload.js';
import {
  MAX_SUBSCRIPTIONS,
  validateSubscriptions,
} from '../../../shared/dataSchema.js';
import { formatDateInTimeZone } from '../dates.js';
import { dismissNotifications, visibleNotifications } from '../notificationRecords.js';
import { applySettingsUpdate, clientSettings } from '../settingsPolicy.js';

const uploadedIconFilename = (url) =>
  /^\/api\/uploads\/([a-f0-9-]+\.(?:png|jpg|webp))$/i.exec(String(url || ''))?.[1] || '';

const uploadedWallpaperFilename = (url) => {
  try {
    const parsed = new URL(String(url || ''), 'http://uploads.invalid');
    if (!['http:', 'https:'].includes(parsed.protocol)) return '';
    // Recognize local-file references in absolute URLs, query strings and encoded paths.
    const pathname = path.posix.normalize(decodeURIComponent(parsed.pathname));
    return /^\/api\/uploads\/(wallpaper-[a-f0-9-]+\.(?:png|jpg|webp))$/i.exec(pathname)?.[1] || '';
  } catch { return ''; }
};

const clientUserData = (data, timeZone) => ({
  ...data,
  notifications: visibleNotifications(data?.notifications),
  settings: clientSettings(data?.settings, timeZone),
});

const clientFeatureData = (feature, data, timeZone) => {
  if (feature === 'settings') return clientSettings(data, timeZone);
  if (feature === 'notifications') return visibleNotifications(data);
  return data;
};

export const registerDataRoutes = ({
  app,
  auth,
  storage,
  uploadsDir,
  maxIconBytes,
  maxWallpaperBytes = 8 * 1024 * 1024,
  config,
}) => {
  const timeZone = config?.timeZone || 'Asia/Shanghai';
  const iconUpload = createIconUpload({ uploadsDir, maxIconBytes });
  const wallpaperUpload = createIconUpload({
    uploadsDir,
    maxIconBytes: maxWallpaperBytes,
    filenamePrefix: 'wallpaper-',
  });
  const removeUnusedWallpaper = async (username, filename) => {
    let inUse = false;
    await storage.updateUserData(username, async (data) => {
      inUse = uploadedWallpaperFilename(data.settings.wallpaper?.url) === filename;
      if (!inUse) {
        await fs.unlink(path.join(uploadsDir, filename)).catch((err) => {
          if (err?.code !== 'ENOENT') throw err;
        });
      }
      return data;
    });
    return !inUse;
  };
  const expectedRevision = (req) => {
    const raw = String(req.get('if-match') || '').trim().replace(/^W\//, '').replaceAll('"', '');
    // A missing or empty precondition must reach the 428 branch, not become revision 0.
    if (!/^\d+$/.test(raw)) return null;
    const revision = Number(raw);
    return Number.isInteger(revision) && revision >= 0 ? revision : null;
  };
  const updateFeature = async (req, res, feature, updater, afterSuccess) => {
    try {
      const result = await storage.updateUserFeature(
        req.user.username,
        feature,
        expectedRevision(req),
        updater
      );
      if (afterSuccess) {
        try {
          await afterSuccess(result.data);
        } catch (cleanupError) {
          // The feature write is already committed. Report success to preserve
          // truthful revision semantics and leave file cleanup as best effort.
          console.error('Post-update cleanup failed', {
            feature,
            message: cleanupError?.message || 'cleanup_failed',
          });
        }
      }
      res.setHeader('ETag', `"${result.revision}"`);
      const responseData = clientFeatureData(feature, result.data, timeZone);
      return res.json({ success: true, data: responseData, revision: result.revision });
    } catch (err) {
      const status = err?.statusCode || 500;
      return res.status(status).json({
        success: false,
        message: err?.message || 'update_failed',
        ...(err?.currentRevision ? { currentRevision: err.currentRevision } : {}),
      });
    }
  };

  app.get('/api/data', auth.authMiddleware, async (req, res) => {
    res.json({
      ...clientUserData(await storage.loadUserData(req.user.username), timeZone),
      serverTime: Date.now(),
    });
  });

  app.post('/api/subscriptions', auth.authMiddleware, async (req, res) => {
    const subscription = {
      ...req.body,
      createdAt: formatDateInTimeZone(timeZone),
    };
    const error = validateSubscriptions([subscription]);
    if (error) return res.status(400).json({ success: false, message: error });
    return updateFeature(req, res, 'subscriptions', (subscriptions) => {
      if (subscriptions.some((item) => item.id === subscription.id)) {
        const conflict = new Error('duplicate_subscription_id');
        conflict.statusCode = 409;
        throw conflict;
      }
      if (subscriptions.length >= MAX_SUBSCRIPTIONS) {
        const full = new Error('too_many_subscriptions');
        full.statusCode = 400;
        throw full;
      }
      return [...subscriptions, subscription];
    });
  });

  app.put('/api/subscriptions/:id', auth.authMiddleware, async (req, res) => {
    const subscription = { ...req.body };
    if (subscription?.id !== req.params.id) {
      return res.status(400).json({ success: false, message: 'subscription_id_mismatch' });
    }
    const error = validateSubscriptions([subscription]);
    if (error) return res.status(400).json({ success: false, message: error });
    let replacedIcon = '';
    return updateFeature(req, res, 'subscriptions', (subscriptions) => {
      if (!subscriptions.some((item) => item.id === subscription.id)) {
        const missing = new Error('subscription_not_found');
        missing.statusCode = 404;
        throw missing;
      }
      const previous = subscriptions.find((item) => item.id === subscription.id);
      subscription.createdAt = previous?.createdAt;
      if (previous?.iconUrl !== subscription.iconUrl) {
        replacedIcon = uploadedIconFilename(previous?.iconUrl);
      }
      return subscriptions.map((item) => item.id === subscription.id ? subscription : item);
    }, async (subscriptions) => {
      if (!replacedIcon || subscriptions.some((item) => uploadedIconFilename(item.iconUrl) === replacedIcon)) return;
      await fs.unlink(path.join(uploadsDir, replacedIcon)).catch((err) => {
        if (err?.code !== 'ENOENT') throw err;
      });
    });
  });

  app.delete('/api/subscriptions/:id', auth.authMiddleware, async (req, res) => {
    let removedIcon = '';
    return updateFeature(req, res, 'subscriptions', (subscriptions) => {
      const removed = subscriptions.find((item) => item.id === req.params.id);
      if (!removed) {
        const missing = new Error('subscription_not_found');
        missing.statusCode = 404;
        throw missing;
      }
      removedIcon = uploadedIconFilename(removed.iconUrl);
      return subscriptions.filter((item) => item.id !== req.params.id);
    }, async (subscriptions) => {
      if (!removedIcon || subscriptions.some((item) => uploadedIconFilename(item.iconUrl) === removedIcon)) return;
      await fs.unlink(path.join(uploadsDir, removedIcon)).catch((err) => {
        if (err?.code !== 'ENOENT') throw err;
      });
    });
  });

  app.post('/api/subscriptions/batch-delete', auth.authMiddleware, async (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((id) => typeof id === 'string') : [];
    if (!ids.length) return res.status(400).json({ success: false, message: 'missing_ids' });
    const idSet = new Set(ids);
    let removedIcons = [];
    return updateFeature(req, res, 'subscriptions', (subscriptions) => {
      removedIcons = subscriptions
        .filter((item) => idSet.has(item.id))
        .map((item) => uploadedIconFilename(item.iconUrl))
        .filter(Boolean);
      return subscriptions.filter((item) => !idSet.has(item.id));
    }, async (subscriptions) => {
      const retained = new Set(subscriptions.map((item) => uploadedIconFilename(item.iconUrl)).filter(Boolean));
      await Promise.all(removedIcons.filter((icon) => !retained.has(icon)).map((icon) =>
        fs.unlink(path.join(uploadsDir, icon)).catch((err) => {
          if (err?.code !== 'ENOENT') throw err;
        })
      ));
    });
  });

  app.put('/api/settings', auth.authMiddleware, async (req, res) => {
    const settings = req.body;
    let replacedWallpaper = '';
    return updateFeature(req, res, 'settings', (currentSettings) => {
      const nextSettings = applySettingsUpdate(currentSettings, settings, timeZone);
      if (currentSettings.wallpaper?.url !== nextSettings.wallpaper?.url) {
        replacedWallpaper = uploadedWallpaperFilename(currentSettings.wallpaper?.url);
      }
      return nextSettings;
    }, async () => {
      if (replacedWallpaper) await removeUnusedWallpaper(req.user.username, replacedWallpaper);
    });
  });

  const dismissalClock = () => ({ today: formatDateInTimeZone(timeZone), nowMs: Date.now() });

  app.delete('/api/notifications/:id', auth.authMiddleware, async (req, res) =>
    updateFeature(req, res, 'notifications', (notifications) =>
      dismissNotifications(notifications, (item) => item?.id === req.params.id, dismissalClock())
    )
  );

  app.delete('/api/notifications', auth.authMiddleware, async (req, res) =>
    updateFeature(req, res, 'notifications', (notifications) =>
      dismissNotifications(notifications, () => true, dismissalClock())
    )
  );
  app.post('/api/icons', auth.authMiddleware, async (req, res) => {
    await storage.ensureDataDir();
    iconUpload.single('file')(req, res, (err) => {
      if (err?.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ ok: false, message: 'icon_too_large' });
      }
      if (err) return res.status(400).json({ ok: false, message: err.message || 'upload_failed' });
      if (!req.file?.filename) return res.status(400).json({ ok: false, message: 'missing_file' });
      res.json({ ok: true, url: `/api/uploads/${req.file.filename}` });
    });
  });
  app.post('/api/wallpapers', auth.authMiddleware, async (req, res) => {
    await storage.ensureDataDir();
    wallpaperUpload.single('file')(req, res, (err) => {
      if (err?.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ ok: false, message: 'wallpaper_too_large' });
      }
      if (err) return res.status(400).json({ ok: false, message: err.message || 'upload_failed' });
      if (!req.file?.filename) return res.status(400).json({ ok: false, message: 'missing_file' });
      res.json({ ok: true, url: `/api/uploads/${req.file.filename}` });
    });
  });
  app.delete('/api/wallpapers/:filename', auth.authMiddleware, async (req, res) => {
    const filename = String(req.params.filename || '');
    if (!/^wallpaper-[a-f0-9-]+\.(png|jpg|webp)$/i.test(filename) || path.basename(filename) !== filename) {
      return res.status(400).json({ ok: false, message: 'invalid_wallpaper_filename' });
    }
    const removed = await removeUnusedWallpaper(req.user.username, filename);
    if (!removed) return res.status(409).json({ ok: false, message: 'wallpaper_in_use' });
    res.json({ ok: true });
  });
  app.delete('/api/icons/:filename', auth.authMiddleware, async (req, res) => {
    const filename = String(req.params.filename || '');
    if (!/^[a-f0-9-]+\.(png|jpg|webp)$/i.test(filename) || path.basename(filename) !== filename) {
      return res.status(400).json({ ok: false, message: 'invalid_icon_filename' });
    }
    let inUse = false;
    await storage.updateUserData(req.user.username, async (data) => {
      inUse = data.subscriptions.some(sub => uploadedIconFilename(sub.iconUrl) === filename);
      if (!inUse) {
        await fs.unlink(path.join(uploadsDir, filename)).catch((err) => {
          if (err?.code !== 'ENOENT') throw err;
        });
      }
      return data;
    });
    if (inUse) return res.status(409).json({ ok: false, message: 'icon_in_use' });
    res.json({ ok: true });
  });
};
