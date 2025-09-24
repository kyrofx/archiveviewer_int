class ArchiveViewer {
    constructor() {
        this.apiUrl = '';
        this.currentPath = '';
        this.currentUser = null;
        this.authenticated = false;
        this.viewMode = 'list'; // list or grid
        this.searchTimeout = null;
        this.imageObserver = null;
        this.init();
    }

    async init() {
        await this.checkAuth();
        this.bindEvents();
        this.initTheme();
        this.setupImageObserver();

        if (this.authenticated) {
            await this.loadArchive();
            await this.loadStats();
        }
    }

    setupImageObserver() {
        if ('IntersectionObserver' in window) {
            this.imageObserver = new IntersectionObserver((entries) => {
                entries.forEach(entry => {
                    if (entry.isIntersecting) {
                        const img = entry.target;
                        const src = img.dataset.src;
                        if (src && !img.src) {
                            this.loadImage(img, src);
                        }
                        this.imageObserver.unobserve(img);
                    }
                });
            }, {
                rootMargin: '50px 0px',
                threshold: 0.01
            });
        }
    }

    loadImage(img, src) {
        const preloadImg = new Image();

        preloadImg.onload = () => {
            img.src = src;
            img.classList.remove('loading');
        };

        preloadImg.onerror = () => {
            img.classList.remove('loading');
            img.classList.add('error');
            img.alt = 'Failed to load image';
        };

        preloadImg.src = src;
    }

    bindEvents() {
        // Authentication
        document.getElementById('loginForm').addEventListener('submit', this.handleLogin.bind(this));
        document.getElementById('logoutBtn').addEventListener('click', this.handleLogout.bind(this));

        // Filters
        document.getElementById('applyFilters').addEventListener('click', this.handleFilters.bind(this));
        document.getElementById('clearFilters').addEventListener('click', this.clearFilters.bind(this));
        document.getElementById('searchInput').addEventListener('input', this.handleFilterInput.bind(this));
        document.getElementById('serviceFilter').addEventListener('change', this.handleFilters.bind(this));
        document.getElementById('mediaTypeFilter').addEventListener('change', this.handleFilters.bind(this));
        document.getElementById('sortFilter').addEventListener('change', this.handleFilters.bind(this));

        // View toggles
        document.getElementById('gridViewBtn').addEventListener('click', () => this.setViewMode('grid'));
        document.getElementById('listViewBtn').addEventListener('click', () => this.setViewMode('list'));

        // Theme toggle
        document.getElementById('darkModeToggle').addEventListener('click', this.toggleTheme.bind(this));

        // Refresh button
        document.getElementById('refreshBtn').addEventListener('click', this.refresh.bind(this));

        // Post viewer modal
        document.getElementById('closePostModal').addEventListener('click', this.closePostModal.bind(this));

        // Close modals when clicking outside
        document.getElementById('postModal').addEventListener('click', (e) => {
            if (e.target.id === 'postModal') this.closePostModal();
        });

        // Close modals with Escape key
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                this.closePostModal();
            }
        });

        // Breadcrumb navigation
        document.getElementById('breadcrumb').addEventListener('click', this.handleBreadcrumbClick.bind(this));
    }

    async checkAuth() {
        try {
            const response = await fetch('/api/auth/status');
            const data = await response.json();
            this.authenticated = data.authenticated;

            if (this.authenticated) {
                document.getElementById('loginModal').classList.remove('show');
                document.getElementById('logoutBtn').style.display = 'block';
            } else {
                document.getElementById('loginModal').classList.add('show');
                document.getElementById('logoutBtn').style.display = 'none';
            }
        } catch (error) {
            console.error('Auth check error:', error);
            this.authenticated = false;
        }
    }

    async handleLogin(e) {
        e.preventDefault();

        const username = document.getElementById('username').value;
        const password = document.getElementById('password').value;

        try {
            const response = await fetch('/api/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, password })
            });

            const data = await response.json();

            if (data.success) {
                this.authenticated = true;
                document.getElementById('loginModal').classList.remove('show');
                document.getElementById('logoutBtn').style.display = 'block';
                this.showNotification('Login successful', 'success');
                await this.loadArchive();
                await this.loadStats();
            } else {
                this.showNotification('Invalid credentials', 'error');
            }
        } catch (error) {
            console.error('Login error:', error);
            this.showNotification('Login failed', 'error');
        }
    }

    async handleLogout() {
        try {
            await fetch('/api/logout', { method: 'POST' });
            this.authenticated = false;
            document.getElementById('loginModal').classList.add('show');
            document.getElementById('logoutBtn').style.display = 'none';
            this.showNotification('Logged out successfully', 'success');
        } catch (error) {
            console.error('Logout error:', error);
        }
    }

    async loadArchive() {
        const container = document.getElementById('archiveContent');
        container.innerHTML = '<div class="loading"><i class="fas fa-spinner fa-spin"></i> Loading archive...</div>';

        try {
            const response = await fetch('/api/archive');
            const users = await response.json();

            this.renderUsers(users);
        } catch (error) {
            console.error('Error loading archive:', error);
            container.innerHTML = '<div class="error">Error loading archive</div>';
        }
    }

    async loadUserPosts(username) {
        const container = document.getElementById('archiveContent');
        container.innerHTML = '<div class="loading"><i class="fas fa-spinner fa-spin"></i> Loading posts...</div>';

        try {
            const response = await fetch(`/api/archive/user/${encodeURIComponent(username)}`);
            const posts = await response.json();

            this.currentUser = username;
            this.updateBreadcrumb([
                { name: 'Archive Home', path: '' },
                { name: username, path: username }
            ]);

            this.renderPosts(posts);
        } catch (error) {
            console.error('Error loading user posts:', error);
            container.innerHTML = '<div class="error">Error loading posts</div>';
        }
    }

    async handleFilters() {
        const query = document.getElementById('searchInput').value.trim();
        const service = document.getElementById('serviceFilter').value;
        const mediaType = document.getElementById('mediaTypeFilter').value;
        const sort = document.getElementById('sortFilter').value;

        const container = document.getElementById('archiveContent');

        // If no filters are applied, show all users
        if (!query && !service && !mediaType) {
            this.currentUser = null;
            this.updateBreadcrumb([{ name: 'Archive Home', path: '' }]);
            await this.loadArchive();
            return;
        }

        // If filters are applied, search through posts
        container.innerHTML = '<div class="loading"><i class="fas fa-spinner fa-spin"></i> Filtering...</div>';

        try {
            const params = new URLSearchParams({
                ...(query && { q: query }),
                ...(service && { service }),
                ...(mediaType && { mediaType }),
                ...(sort && { sort })
            });

            let endpoint = '/api/archive/search';
            if (this.currentUser && !query) {
                // If we're viewing a specific user and only changing filters (not search), filter their posts
                endpoint = `/api/archive/user/${encodeURIComponent(this.currentUser)}`;
            }

            const response = await fetch(`${endpoint}${params.toString() ? '?' + params : ''}`);
            const data = await response.json();

            let breadcrumbItems = [{ name: 'Archive Home', path: '' }];
            if (this.currentUser && !query) {
                breadcrumbItems.push({ name: this.currentUser, path: this.currentUser });
                if (service || mediaType) {
                    breadcrumbItems.push({ name: 'Filtered', path: 'filtered' });
                }
            } else {
                breadcrumbItems.push({ name: 'Filtered Results', path: 'search' });
            }

            this.updateBreadcrumb(breadcrumbItems);

            if (endpoint.includes('search')) {
                this.renderSearchResults(data, sort);
            } else {
                this.renderPosts(this.applyClientSideFilters(data, { service, mediaType, sort }));
            }
        } catch (error) {
            console.error('Error filtering:', error);
            container.innerHTML = '<div class="error">Filtering failed</div>';
        }
    }

    handleFilterInput() {
        clearTimeout(this.searchTimeout);
        this.searchTimeout = setTimeout(() => {
            this.handleFilters();
        }, 500);
    }

    clearFilters() {
        document.getElementById('searchInput').value = '';
        document.getElementById('serviceFilter').value = '';
        document.getElementById('mediaTypeFilter').value = '';
        document.getElementById('sortFilter').value = 'newest';
        this.handleFilters();
    }

    applyClientSideFilters(posts, filters) {
        let filtered = [...posts];

        // Apply service filter
        if (filters.service) {
            filtered = filtered.filter(post => post.service === filters.service);
        }

        // Apply media type filter
        if (filters.mediaType) {
            filtered = filtered.filter(post => {
                if (filters.mediaType === 'video') {
                    return post.mediaFiles.some(file => file.type === 'video');
                }
                if (filters.mediaType === 'image') {
                    return post.mediaFiles.some(file => file.type === 'image');
                }
                if (filters.mediaType === 'attachment') {
                    return post.hasAttachments;
                }
                return true;
            });
        }

        // Apply sorting
        if (filters.sort) {
            switch (filters.sort) {
                case 'oldest':
                    filtered.sort((a, b) => new Date(a.published) - new Date(b.published));
                    break;
                case 'title':
                    filtered.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
                    break;
                case 'newest':
                default:
                    filtered.sort((a, b) => new Date(b.published) - new Date(a.published));
                    break;
            }
        }

        return filtered;
    }

    async loadStats() {
        try {
            const response = await fetch('/api/archive/stats');
            const stats = await response.json();

            const statsElement = document.getElementById('archiveStats');
            statsElement.textContent = `${stats.totalUsers} users • ${stats.totalPosts} posts • ${stats.formattedSize}`;
        } catch (error) {
            console.error('Error loading stats:', error);
        }
    }

    renderUsers(users) {
        const container = document.getElementById('archiveContent');

        if (users.length === 0) {
            container.innerHTML = '<div class="empty-state">No users found in archive</div>';
            return;
        }

        const usersHtml = users.map(user => `
            <div class="user-card" onclick="app.loadUserPosts('${user.name}')">
                <div class="user-header">
                    <h3 class="user-name">${this.escapeHtml(user.displayName || user.name)}</h3>
                    <span class="service-badge ${user.service}">${user.service}</span>
                </div>
                <div class="user-stats">
                    <span class="post-count"><i class="fas fa-images"></i> ${user.postCount} posts</span>
                </div>
            </div>
        `).join('');

        container.innerHTML = `<div class="users-grid">${usersHtml}</div>`;
    }

    renderPosts(posts) {
        const container = document.getElementById('archiveContent');

        if (posts.length === 0) {
            container.innerHTML = '<div class="empty-state">No posts found for this user</div>';
            return;
        }

        const postsHtml = posts.map(post => this.renderPostCard(post)).join('');
        container.innerHTML = `<div class="posts-${this.viewMode}">${postsHtml}</div>`;
    }

    renderSearchResults(data, sort) {
        const container = document.getElementById('archiveContent');

        if (data.results.length === 0) {
            container.innerHTML = '<div class="empty-state">No results found</div>';
            return;
        }

        // Apply client-side sorting if needed
        let results = [...data.results];
        if (sort) {
            switch (sort) {
                case 'oldest':
                    results.sort((a, b) => new Date(a.published) - new Date(b.published));
                    break;
                case 'title':
                    results.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
                    break;
                case 'newest':
                default:
                    results.sort((a, b) => new Date(b.published) - new Date(a.published));
                    break;
            }
        }

        const resultsHtml = results.map(post => this.renderPostCard(post, true)).join('');
        const pagination = data.hasMore ? `
            <div class="search-pagination">
                <p>Showing ${data.results.length} of ${data.total} results</p>
            </div>
        ` : '';

        container.innerHTML = `
            <div class="search-results">
                <div class="posts-${this.viewMode}">${resultsHtml}</div>
                ${pagination}
            </div>
        `;
    }

    renderPostCard(post, showUsername = false) {
        const mediaPreview = this.getMediaPreview(post.mediaFiles[0]);
        const date = new Date(post.published).toLocaleDateString();
        const title = post.title || post.substring || 'Untitled';

        // Check if post has video content
        const hasVideo = post.mediaFiles.some(file => file.type === 'video');
        const hasImage = post.mediaFiles.some(file => file.type === 'image');

        return `
            <div class="post-card" onclick="app.openPost('${showUsername ? post.username : this.currentUser}', '${post.folderName}')">
                <div class="post-media">
                    ${mediaPreview}
                    ${hasVideo ? '<div class="video-indicator"><i class="fas fa-play"></i></div>' : ''}
                    ${hasVideo ? '<div class="video-overlay"><i class="fas fa-video"></i> VIDEO</div>' : ''}
                    ${post.hasAttachments ? '<div class="attachment-indicator"><i class="fas fa-paperclip"></i> +</div>' : ''}
                    <div class="media-count">
                        <i class="fas fa-${hasVideo ? 'video' : 'images'}"></i> ${post.mediaCount}
                    </div>
                </div>
                <div class="post-content">
                    ${showUsername ? `<div class="post-username">@${post.username}</div>` : ''}
                    <h4 class="post-title">${this.escapeHtml(title)}</h4>
                    <div class="post-meta">
                        <span class="post-date">${date}</span>
                        <span class="service-badge ${post.service}">${post.service}</span>
                    </div>
                </div>
            </div>
        `;
    }

    getMediaPreview(mediaFile) {
        if (!mediaFile) return '<div class="no-media"><i class="fas fa-file-alt"></i></div>';

        if (mediaFile.type === 'video') {
            return `
                <video class="media-preview" poster="" preload="metadata">
                    <source src="${mediaFile.downloadUrl}" type="video/mp4">
                </video>
            `;
        } else {
            // Use lazy loading with intersection observer for better mobile performance
            const uniqueId = `img_${Math.random().toString(36).substr(2, 9)}`;
            setTimeout(() => this.observeImage(uniqueId), 0);
            return `<img class="media-preview loading" id="${uniqueId}" data-src="${mediaFile.downloadUrl}" alt="Preview" loading="lazy">`;
        }
    }

    observeImage(imageId) {
        const img = document.getElementById(imageId);
        if (img && this.imageObserver) {
            this.imageObserver.observe(img);
        } else if (img) {
            // Fallback for browsers without IntersectionObserver
            this.loadImage(img, img.dataset.src);
        }
    }

    async openPost(username, postId) {
        try {
            const response = await fetch(`/api/archive/user/${encodeURIComponent(username)}/post/${encodeURIComponent(postId)}`);
            const post = await response.json();

            this.showPostModal(post, username);
        } catch (error) {
            console.error('Error loading post:', error);
            this.showNotification('Error loading post', 'error');
        }
    }

    showPostModal(post, username) {
        const modal = document.getElementById('postModal');

        document.getElementById('modalUserName').textContent = username;
        document.getElementById('modalService').textContent = post.service;
        document.getElementById('modalService').className = `service-badge ${post.service}`;
        document.getElementById('modalDate').textContent = new Date(post.published).toLocaleString();
        document.getElementById('modalPostTitle').textContent = post.title || 'Untitled';
        document.getElementById('modalPostContent').innerHTML = post.content || post.substring || '';

        // Render media
        const mediaViewer = document.getElementById('mediaViewer');
        if (post.mediaFiles && post.mediaFiles.length > 0) {
            const mediaHtml = post.mediaFiles.map(file => {
                if (file.type === 'video') {
                    return `
                        <video controls class="modal-media">
                            <source src="${file.downloadUrl}" type="video/mp4">
                            Your browser does not support the video tag.
                        </video>
                    `;
                } else {
                    return `<img src="${file.downloadUrl}" class="modal-media" alt="${file.name}">`;
                }
            }).join('');
            mediaViewer.innerHTML = mediaHtml;
        } else {
            mediaViewer.innerHTML = '<div class="no-media">No media files</div>';
        }

        // Render attachments
        const attachmentsList = document.getElementById('attachmentsList');
        if (post.attachments && post.attachments.length > 0) {
            const attachmentsHtml = post.attachments.map(attachment => `
                <a href="${attachment.downloadUrl}" target="_blank" class="attachment-link">
                    <i class="fas fa-paperclip"></i> ${attachment.name}
                </a>
            `).join('');
            attachmentsList.innerHTML = `<h4>Attachments:</h4>${attachmentsHtml}`;
        } else {
            attachmentsList.innerHTML = '';
        }

        modal.classList.add('show');
    }

    closePostModal() {
        document.getElementById('postModal').classList.remove('show');
    }

    setViewMode(mode) {
        this.viewMode = mode;
        document.getElementById('gridViewBtn').classList.toggle('active', mode === 'grid');
        document.getElementById('listViewBtn').classList.toggle('active', mode === 'list');

        // Re-render current content
        if (this.currentUser) {
            this.loadUserPosts(this.currentUser);
        } else {
            this.loadArchive();
        }
    }

    updateBreadcrumb(items) {
        const breadcrumb = document.getElementById('breadcrumb');
        const html = items.map((item, index) => {
            const isLast = index === items.length - 1;
            return `
                <span class="breadcrumb-item ${isLast ? 'active' : ''}" ${!isLast ? `onclick="app.navigateTo('${item.path}')"` : ''}>
                    ${index === 0 ? '<i class="fas fa-home"></i>' : ''} ${this.escapeHtml(item.name)}
                </span>
                ${!isLast ? '<i class="fas fa-chevron-right breadcrumb-separator"></i>' : ''}
            `;
        }).join('');

        breadcrumb.innerHTML = html;
    }

    handleBreadcrumbClick(e) {
        const item = e.target.closest('.breadcrumb-item');
        if (item && !item.classList.contains('active')) {
            const path = item.dataset.path;
            this.navigateTo(path);
        }
    }

    navigateTo(path) {
        if (path === '') {
            this.currentUser = null;
            this.updateBreadcrumb([{ name: 'Archive Home', path: '' }]);
            this.loadArchive();
        } else if (path !== 'search') {
            this.loadUserPosts(path);
        }
    }

    refresh() {
        if (this.currentUser) {
            this.loadUserPosts(this.currentUser);
        } else {
            this.loadArchive();
        }
        this.loadStats();
    }

    initTheme() {
        const theme = localStorage.getItem('theme') || 'light';
        document.documentElement.setAttribute('data-theme', theme);
        this.updateThemeIcon(theme);
    }

    toggleTheme() {
        const currentTheme = document.documentElement.getAttribute('data-theme');
        const newTheme = currentTheme === 'dark' ? 'light' : 'dark';

        document.documentElement.setAttribute('data-theme', newTheme);
        localStorage.setItem('theme', newTheme);
        this.updateThemeIcon(newTheme);
    }

    updateThemeIcon(theme) {
        const icon = document.querySelector('#darkModeToggle i');
        icon.className = theme === 'dark' ? 'fas fa-sun' : 'fas fa-moon';
    }

    showNotification(message, type = 'info') {
        const notification = document.getElementById('notification');
        notification.textContent = message;
        notification.className = `notification ${type} show`;

        setTimeout(() => {
            notification.classList.remove('show');
        }, 3000);
    }

    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
}

// Initialize the app
const app = new ArchiveViewer();