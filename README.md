# File Downloader Pro

A professional web application for downloading and managing files from URLs.

## Features

- 🚀 **Fast Downloads**: Download files from any URL
- 📁 **File Management**: View, organize and delete downloaded files
- 👁️ **File Viewer**: Preview images, videos, PDFs, and text files
- 🎨 **Professional UI**: Clean, responsive design
- 🐳 **Docker Support**: Easy deployment with Docker
- 📱 **Mobile Friendly**: Works on all devices

## Quick Start

### Using Docker (Recommended)

1. Clone or create the project directory
2. Run with Docker Compose:

```bash
docker-compose up -d
```

3. Open http://localhost:3001 in your browser

### Manual Setup

1. Install dependencies:
```bash
npm install
```

2. Start the server:
```bash
npm start
```

3. Open http://localhost:3001 in your browser

## Usage

1. **Download Files**: Enter a URL and optional filename, then click "Download File"
2. **View Files**: Click the "View" button to preview files in the browser
3. **Download Files**: Use the "Download" button to save files to your device
4. **Delete Files**: Use the trash icon to remove unwanted files

## API Endpoints

- `POST /api/download` - Download a file from URL
- `GET /api/files` - List all downloaded files
- `DELETE /api/files/:filename` - Delete a specific file

## Configuration

Environment variables:
- `PORT` - Server port (default: 3001)
- `DOWNLOAD_DIR` - Download directory path (default: ./downloads)

## File Types Supported

- **Images**: JPG, PNG, GIF, SVG, WebP
- **Videos**: MP4, WebM, AVI, MOV
- **Audio**: MP3, WAV, OGG
- **Documents**: PDF, TXT, JSON, XML
- **Archives**: ZIP, RAR, TAR
- And many more...

## Security

- Files are stored in a dedicated downloads directory
- No file execution capabilities
- Input validation on all endpoints
- CORS enabled for cross-origin requests