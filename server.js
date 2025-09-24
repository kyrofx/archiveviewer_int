const express = require('express');
const cors = require('cors');
const fs = require('fs-extra');
const path = require('path');
const mime = require('mime-types');
const session = require('express-session');

const app = express();
const PORT = process.env.PORT || 3001;
const ARCHIVE_DIR = process.env.ARCHIVE_DIR || '/Volumes/ARCHIVE_1tb';

// Authentication credentials - for viewing only
const AUTH_USERNAME = 'kyro';
const AUTH_PASSWORD = 'Ami2us';

app.use(cors());
app.use(express.json());

// Session middleware
app.use(session({
    secret: 'file-downloader-secret-key-2024',
    resave: false,
    saveUninitialized: true,
    cookie: {
        secure: false, // Set to true if using HTTPS
        maxAge: 24 * 60 * 60 * 1000 // 24 hours
    }
}));

// Authentication middleware
function requireAuth(req, res, next) {
    if (req.session && req.session.authenticated) {
        return next();
    }
    return res.status(401).json({ error: 'Authentication required' });
}

// Serve static files with proper MIME types and cache control
app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders: (res, filepath) => {
    if (filepath.endsWith('.css')) {
      res.setHeader('Content-Type', 'text/css');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    } else if (filepath.endsWith('.js')) {
      res.setHeader('Content-Type', 'application/javascript');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    } else if (filepath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
  }
}));

// Serve archive files for viewing
app.use('/archive', express.static(ARCHIVE_DIR));

// Ensure archive directory exists
if (!fs.existsSync(ARCHIVE_DIR)) {
    console.error(`Archive directory does not exist: ${ARCHIVE_DIR}`);
    process.exit(1);
}

// Archive viewing functions

// Authentication endpoints
app.post('/api/login', (req, res) => {
    const { username, password } = req.body;

    if (username === AUTH_USERNAME && password === AUTH_PASSWORD) {
        req.session.authenticated = true;
        res.json({ success: true, message: 'Login successful' });
    } else {
        res.status(401).json({ error: 'Invalid credentials' });
    }
});

app.post('/api/logout', (req, res) => {
    req.session.destroy(err => {
        if (err) {
            return res.status(500).json({ error: 'Could not log out' });
        }
        res.json({ success: true, message: 'Logout successful' });
    });
});

app.get('/api/auth/status', (req, res) => {
    res.json({ authenticated: !!(req.session && req.session.authenticated) });
});

// Archive viewer functions

// Get archive structure - specifically designed for ktoolbox exports
async function getArchiveStructure(dirPath, relativePath = '') {
    const items = [];

    try {
        const entries = await fs.readdir(dirPath, { withFileTypes: true });

        for (const entry of entries) {
            if (entry.name.startsWith('.')) continue; // Skip hidden files

            const fullPath = path.join(dirPath, entry.name);
            const itemRelativePath = relativePath ? path.join(relativePath, entry.name) : entry.name;

            if (entry.isDirectory()) {
                // Check if this contains actual user folders (may be nested)
                const users = await findUsers(fullPath);

                if (users.length > 0) {
                    // This is a service folder with users inside
                    for (const user of users) {
                        const userPostCount = await countUserPosts(user.path);
                        items.push({
                            name: `${entry.name}/${user.name}`,
                            displayName: user.name,
                            type: 'user',
                            path: path.join(itemRelativePath, user.name),
                            postCount: userPostCount,
                            service: await detectService(user.path)
                        });
                    }
                } else {
                    // Check if this is a direct user folder
                    const userPostCount = await countUserPosts(fullPath);
                    if (userPostCount > 0) {
                        items.push({
                            name: entry.name,
                            displayName: entry.name,
                            type: 'user',
                            path: itemRelativePath,
                            postCount: userPostCount,
                            service: await detectService(fullPath)
                        });
                    }
                }
            }
        }
    } catch (error) {
        console.error('Error reading archive directory:', error);
    }

    return items.sort((a, b) => a.name.localeCompare(b.name));
}

// Find users in a directory (handles nested structure)
async function findUsers(dirPath) {
    const users = [];

    try {
        const entries = await fs.readdir(dirPath, { withFileTypes: true });

        for (const entry of entries) {
            if (entry.isDirectory() && !entry.name.startsWith('.')) {
                const subPath = path.join(dirPath, entry.name);
                const postCount = await countUserPosts(subPath);

                if (postCount > 0) {
                    users.push({
                        name: entry.name,
                        path: subPath
                    });
                }
            }
        }
    } catch (error) {
        console.error('Error finding users:', error);
    }

    return users;
}

// Count posts for a user
async function countUserPosts(userPath) {
    try {
        const entries = await fs.readdir(userPath, { withFileTypes: true });
        let postCount = 0;

        for (const entry of entries) {
            if (entry.isDirectory()) {
                const postJsonPath = path.join(userPath, entry.name, 'post.json');
                if (await fs.pathExists(postJsonPath)) {
                    postCount++;
                }
            }
        }

        return postCount;
    } catch (error) {
        return 0;
    }
}

// Detect service from post metadata
async function detectService(userPath) {
    try {
        const entries = await fs.readdir(userPath, { withFileTypes: true });

        for (const entry of entries) {
            if (entry.isDirectory()) {
                const postJsonPath = path.join(userPath, entry.name, 'post.json');
                if (await fs.pathExists(postJsonPath)) {
                    const postData = JSON.parse(await fs.readFile(postJsonPath, 'utf8'));
                    return postData.service || 'unknown';
                }
            }
        }
    } catch (error) {
        // fallback - try to detect from folder structure
    }

    return 'unknown';
}

// Get posts for a specific user
async function getUserPosts(userPath, limit = 50, offset = 0) {
    const posts = [];

    try {
        const entries = await fs.readdir(userPath, { withFileTypes: true });
        let postDirs = entries.filter(entry => entry.isDirectory());

        // Sort by directory name (which often contains timestamps)
        postDirs.sort((a, b) => b.name.localeCompare(a.name));

        const paginatedDirs = postDirs.slice(offset, offset + limit);

        for (const dir of paginatedDirs) {
            const postPath = path.join(userPath, dir.name);
            const postJsonPath = path.join(postPath, 'post.json');

            if (await fs.pathExists(postJsonPath)) {
                try {
                    const postData = JSON.parse(await fs.readFile(postJsonPath, 'utf8'));

                    // Get media files in this post directory
                    const mediaFiles = await getPostMedia(postPath);

                    posts.push({
                        ...postData,
                        folderName: dir.name,
                        mediaFiles,
                        mediaCount: mediaFiles.length,
                        hasAttachments: await fs.pathExists(path.join(postPath, 'attachments'))
                    });
                } catch (parseError) {
                    console.error('Error parsing post.json:', parseError);
                }
            }
        }
    } catch (error) {
        console.error('Error reading user posts:', error);
    }

    return posts;
}

// Get media files from a post directory
async function getPostMedia(postPath) {
    const mediaFiles = [];
    const mediaExtensions = ['.mp4', '.mov', '.avi', '.jpg', '.jpeg', '.png', '.gif', '.webp', '.webm'];

    try {
        const entries = await fs.readdir(postPath, { withFileTypes: true });

        for (const entry of entries) {
            if (entry.isFile() && !entry.name.endsWith('.json')) {
                const ext = path.extname(entry.name).toLowerCase();
                if (mediaExtensions.includes(ext)) {
                    const filePath = path.join(postPath, entry.name);
                    const stats = await fs.stat(filePath);
                    const relativePath = path.relative(ARCHIVE_DIR, filePath);

                    mediaFiles.push({
                        name: entry.name,
                        size: stats.size,
                        type: ext.includes('mp4') || ext.includes('mov') || ext.includes('avi') || ext.includes('webm') ? 'video' : 'image',
                        path: relativePath,
                        downloadUrl: `/archive/${relativePath.replace(/\\/g, '/')}`
                    });
                }
            }
        }
    } catch (error) {
        console.error('Error reading post media:', error);
    }

    return mediaFiles;
}

// Search archive function
async function searchArchive(query, filters = {}) {
    const results = [];
    const searchTerms = query.toLowerCase().split(' ');

    try {
        // Get all users from the archive structure
        const archiveUsers = await getArchiveStructure(ARCHIVE_DIR);

        for (const userInfo of archiveUsers) {
            const userPath = path.join(ARCHIVE_DIR, userInfo.path);
            const posts = await getUserPosts(userPath, 1000, 0); // Get all posts for search

            for (const post of posts) {
                // Apply service filter
                if (filters.service && post.service !== filters.service) continue;

                // Apply media type filter
                if (filters.mediaType) {
                    const hasMediaType = post.mediaFiles.some(file => {
                        if (filters.mediaType === 'video') return file.type === 'video';
                        if (filters.mediaType === 'image') return file.type === 'image';
                        if (filters.mediaType === 'attachment') return post.hasAttachments;
                        return true;
                    });
                    if (!hasMediaType) continue;
                }

                // Search in title, content, and user name
                const searchableText = [
                    post.title || '',
                    post.content || '',
                    post.substring || '',
                    userInfo.displayName || userInfo.name
                ].join(' ').toLowerCase();

                const matches = searchTerms.every(term => searchableText.includes(term));

                if (matches) {
                    results.push({
                        ...post,
                        username: userInfo.name
                    });
                }
            }
        }
    } catch (error) {
        console.error('Error during search:', error);
    }

    // Sort by published date (newest first)
    results.sort((a, b) => new Date(b.published) - new Date(a.published));

    // Apply pagination
    const { limit = 50, offset = 0 } = filters;
    return {
        results: results.slice(offset, offset + limit),
        total: results.length,
        hasMore: results.length > offset + limit
    };
}

// Get archive statistics
async function getArchiveStats() {
    let totalUsers = 0;
    let totalPosts = 0;
    let totalMediaFiles = 0;
    let totalSize = 0;
    const serviceStats = {};

    try {
        const users = await fs.readdir(ARCHIVE_DIR, { withFileTypes: true });

        for (const userEntry of users) {
            if (!userEntry.isDirectory() || userEntry.name.startsWith('.')) continue;

            totalUsers++;
            const userPath = path.join(ARCHIVE_DIR, userEntry.name);
            const service = await detectService(userPath);

            serviceStats[service] = (serviceStats[service] || 0) + 1;

            // Get post count and media stats
            const userPostCount = await countUserPosts(userPath);
            totalPosts += userPostCount;

            // Count media files and calculate size (sample first few posts for performance)
            const posts = await getUserPosts(userPath, 10, 0);
            for (const post of posts) {
                totalMediaFiles += post.mediaCount;

                // Calculate size of media files
                for (const mediaFile of post.mediaFiles) {
                    totalSize += mediaFile.size;
                }
            }
        }
    } catch (error) {
        console.error('Error calculating stats:', error);
    }

    return {
        totalUsers,
        totalPosts,
        totalMediaFiles,
        totalSize,
        serviceStats,
        formattedSize: formatBytes(totalSize)
    };
}

// Format bytes to human readable
function formatBytes(bytes, decimals = 2) {
    if (bytes === 0) return '0 Bytes';

    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB', 'ZB', 'YB'];

    const i = Math.floor(Math.log(bytes) / Math.log(k));

    return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

// Get archive users/creators
app.get('/api/archive', requireAuth, async (req, res) => {
    try {
        const archiveStructure = await getArchiveStructure(ARCHIVE_DIR);
        res.json(archiveStructure);
    } catch (error) {
        console.error('Error listing archive:', error);
        res.status(500).json({ error: 'Failed to list archive' });
    }
});

// Get posts for a specific user
app.get('/api/archive/user/:username', requireAuth, async (req, res) => {
    try {
        const { username } = req.params;
        const { limit = 50, offset = 0 } = req.query;

        const userPath = path.join(ARCHIVE_DIR, username);

        // Security check
        if (!userPath.startsWith(ARCHIVE_DIR)) {
            return res.status(403).json({ error: 'Access denied' });
        }

        if (!await fs.pathExists(userPath)) {
            return res.status(404).json({ error: 'User not found' });
        }

        const posts = await getUserPosts(userPath, parseInt(limit), parseInt(offset));
        res.json(posts);
    } catch (error) {
        console.error('Error listing user posts:', error);
        res.status(500).json({ error: 'Failed to list user posts' });
    }
});

// Get specific post details
app.get('/api/archive/user/:username/post/:postId', requireAuth, async (req, res) => {
    try {
        const { username, postId } = req.params;

        const postPath = path.join(ARCHIVE_DIR, username, postId);
        const postJsonPath = path.join(postPath, 'post.json');

        // Security check
        if (!postPath.startsWith(ARCHIVE_DIR)) {
            return res.status(403).json({ error: 'Access denied' });
        }

        if (!await fs.pathExists(postJsonPath)) {
            return res.status(404).json({ error: 'Post not found' });
        }

        const postData = JSON.parse(await fs.readFile(postJsonPath, 'utf8'));
        const mediaFiles = await getPostMedia(postPath);

        // Get attachments if they exist
        const attachmentsPath = path.join(postPath, 'attachments');
        let attachments = [];
        if (await fs.pathExists(attachmentsPath)) {
            const attachmentEntries = await fs.readdir(attachmentsPath, { withFileTypes: true });
            attachments = attachmentEntries
                .filter(entry => entry.isFile())
                .map(entry => {
                    const relativePath = path.relative(ARCHIVE_DIR, path.join(attachmentsPath, entry.name));
                    return {
                        name: entry.name,
                        downloadUrl: `/archive/${relativePath.replace(/\\/g, '/')}`
                    };
                });
        }

        res.json({
            ...postData,
            mediaFiles,
            attachments,
            folderName: postId
        });
    } catch (error) {
        console.error('Error getting post details:', error);
        res.status(500).json({ error: 'Failed to get post details' });
    }
});

// Search archive
app.get('/api/archive/search', requireAuth, async (req, res) => {
    try {
        const { q, service, mediaType, limit = 50, offset = 0 } = req.query;

        if (!q || q.trim().length < 2) {
            return res.status(400).json({ error: 'Search query must be at least 2 characters' });
        }

        const results = await searchArchive(q, { service, mediaType, limit: parseInt(limit), offset: parseInt(offset) });
        res.json(results);
    } catch (error) {
        console.error('Error searching archive:', error);
        res.status(500).json({ error: 'Failed to search archive' });
    }
});

// Get archive statistics
app.get('/api/archive/stats', requireAuth, async (req, res) => {
    try {
        const stats = await getArchiveStats();
        res.json(stats);
    } catch (error) {
        console.error('Error getting archive stats:', error);
        res.status(500).json({ error: 'Failed to get archive stats' });
    }
});

// Get list of archive files (legacy endpoint - redirects to archive)
app.get('/api/files', requireAuth, async (req, res) => {
    try {
        const archiveStructure = await getArchiveStructure(ARCHIVE_DIR);
        res.json(archiveStructure);
    } catch (error) {
        console.error('Error listing files:', error);
        res.status(500).json({ error: 'Failed to list files' });
    }
});

// Archive viewer - read-only, no file manipulation

// Serve the frontend
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Start the server
app.listen(PORT, () => {
    console.log(`Archive Viewer running on http://localhost:${PORT}`);
    console.log(`Archive directory: ${ARCHIVE_DIR}`);
});