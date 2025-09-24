#!/bin/bash

# Archive Temp Files Cleanup Script
# This script removes .tmp and other temporary file extensions from media files

ARCHIVE_DIR="${1:-/Volumes/ARCHIVE_1tb}"
DRY_RUN="${2:-false}"

# Color codes for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Counters
TOTAL_FOUND=0
TOTAL_RENAMED=0
TOTAL_ERRORS=0

echo -e "${BLUE}Archive Temp Files Cleanup Script${NC}"
echo -e "${BLUE}=================================${NC}"
echo "Archive directory: $ARCHIVE_DIR"

if [ "$DRY_RUN" = "true" ]; then
    echo -e "${YELLOW}DRY RUN MODE - No files will be modified${NC}"
else
    echo -e "${GREEN}LIVE MODE - Files will be renamed${NC}"
fi

echo ""

# Check if archive directory exists
if [ ! -d "$ARCHIVE_DIR" ]; then
    echo -e "${RED}ERROR: Archive directory does not exist: $ARCHIVE_DIR${NC}"
    exit 1
fi

# Function to safely rename file
rename_temp_file() {
    local temp_file="$1"
    local final_file="$2"

    # Check if final file already exists
    if [ -f "$final_file" ]; then
        echo -e "${YELLOW}  SKIP: Target file already exists: $(basename "$final_file")${NC}"
        return 1
    fi

    if [ "$DRY_RUN" = "true" ]; then
        echo -e "${BLUE}  WOULD RENAME: $(basename "$temp_file") -> $(basename "$final_file")${NC}"
        return 0
    else
        if mv "$temp_file" "$final_file"; then
            echo -e "${GREEN}  RENAMED: $(basename "$temp_file") -> $(basename "$final_file")${NC}"
            return 0
        else
            echo -e "${RED}  ERROR: Failed to rename $(basename "$temp_file")${NC}"
            return 1
        fi
    fi
}

# Function to process temp files with given extension
process_temp_files() {
    local extension="$1"
    local description="$2"

    echo -e "${BLUE}Processing $description files...${NC}"

    # Find files with the given extension
    while IFS= read -r -d '' temp_file; do
        TOTAL_FOUND=$((TOTAL_FOUND + 1))

        # Remove the temp extension to get final filename
        final_file="${temp_file%.$extension}"

        echo "Processing: $(basename "$temp_file")"

        if rename_temp_file "$temp_file" "$final_file"; then
            TOTAL_RENAMED=$((TOTAL_RENAMED + 1))
        else
            TOTAL_ERRORS=$((TOTAL_ERRORS + 1))
        fi

    done < <(find "$ARCHIVE_DIR" -name "*.$extension" -type f -print0)

    echo ""
}

# Process different types of temporary files
process_temp_files "tmp" "temporary (.tmp)"
process_temp_files "temp" "temporary (.temp)"
process_temp_files "temporary" "temporary (.temporary)"
process_temp_files "part" "partial download (.part)"

# Also check for files ending with ~ (backup files)
echo -e "${BLUE}Processing backup (~) files...${NC}"
while IFS= read -r -d '' backup_file; do
    TOTAL_FOUND=$((TOTAL_FOUND + 1))

    # Remove the ~ to get final filename
    final_file="${backup_file%~}"

    echo "Processing: $(basename "$backup_file")"

    if rename_temp_file "$backup_file" "$final_file"; then
        TOTAL_RENAMED=$((TOTAL_RENAMED + 1))
    else
        TOTAL_ERRORS=$((TOTAL_ERRORS + 1))
    fi

done < <(find "$ARCHIVE_DIR" -name "*~" -type f -print0)

# Summary
echo -e "${BLUE}=================================${NC}"
echo -e "${BLUE}CLEANUP SUMMARY${NC}"
echo -e "${BLUE}=================================${NC}"
echo "Total temp files found: $TOTAL_FOUND"

if [ "$DRY_RUN" = "true" ]; then
    echo -e "${YELLOW}Files that would be renamed: $TOTAL_RENAMED${NC}"
    echo -e "${YELLOW}Files that would be skipped/errored: $TOTAL_ERRORS${NC}"
    echo ""
    echo -e "${YELLOW}To actually rename files, run:${NC}"
    echo -e "${YELLOW}bash cleanup_temp_files.sh \"$ARCHIVE_DIR\" false${NC}"
else
    echo -e "${GREEN}Files successfully renamed: $TOTAL_RENAMED${NC}"
    if [ $TOTAL_ERRORS -gt 0 ]; then
        echo -e "${RED}Files with errors/skipped: $TOTAL_ERRORS${NC}"
    fi
fi

echo ""
echo -e "${BLUE}Cleanup complete!${NC}"