# Use official Playwright image that already includes Node.js and all browser dependencies
FROM mcr.microsoft.com/playwright:v1.49.0-noble

# Set the working directory
WORKDIR /app

# Copy root and all project files
COPY . .

# Install dependencies for root, backend, and frontend
RUN npm run install:all

# Build the React frontend production assets
RUN npm run build:frontend

# Expose backend API / static frontend port
EXPOSE 3001

# Set production environment variables
ENV NODE_ENV=production
ENV PORT=3001

# Start the application
CMD ["npm", "start"]
