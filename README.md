# AI Test Case Generator

An intelligent agent-based system for generating comprehensive test cases from markdown specifications using AI-powered workflows.

## Features

- **AI-Powered Test Generation**: Leverages advanced AI models to generate detailed test cases from user flow specifications
- **Markdown Input Processing**: Parses markdown files containing user flows, actors, goals, and expected results
- **Multi-Agent Architecture**: Uses specialized agents for parsing, test case generation, and Google Sheets synchronization
- **Workflow Orchestration**: Built on Mastra framework for reliable agent coordination
- **Google Sheets Integration**: Automatically syncs generated test cases to Google Sheets for collaboration

## Architecture

The system consists of several key components:

### Agents

- **Parser Agent**: Extracts structured user flows from markdown specifications
- **Test Case Generator Agent**: Generates comprehensive test cases from parsed flows
- **Sheet Sync Generator Agent**: Handles Google Sheets integration
- **Weather Agent**: Demo agent for weather-related functionality

### Tools

- **Parser Tool**: Markdown parsing and structure extraction
- **Test Case Generator Tool**: AI-powered test case generation
- **Google Sheets MCP Tool**: Google Sheets integration via Model Context Protocol
- **Sheet Sync Generator Tool**: Synchronization management

### Workflows

- **Test Case Workflow**: Orchestrates the complete test case generation process
- **Weather Workflow**: Demo workflow for weather data processing

## Getting Started

### Prerequisites

- Node.js >= 20.9.0
- pnpm package manager
- Google Sheets API credentials (for Sheets integration)

### Installation

```bash
# Clone the repository
git clone <repository-url>
cd ai-test-case-generator

# Install dependencies
pnpm install
```

### Configuration

1. Set up your environment variables:

```bash
# Copy environment template and fill in your values
cp .env.example .env
```

2. Configure Google Sheets integration (if using):
   - Set up Google Cloud Project
   - Enable Google Sheets API
   - Generate service account credentials
   - Add credentials to your environment

### Usage

```bash
# Development mode
pnpm dev

# Build the project
pnpm build

# Start production server
pnpm start
```

## Input Format

The system expects markdown files with the following structure:

```markdown
# Feature: User Authentication

## Flow: Login Process

- **Actor**: User
- **Goal**: Successfully log into the application
- **Main Path**:
  1. Navigate to login page
  2. Enter valid credentials
  3. Click login button
- **Alternatives**:
  - Use "Remember Me" option
  - Login with social media
- **Expected Result**: User is redirected to dashboard
```

## Output

Generated test cases include:

- Test case ID and title
- Preconditions and test steps
- Expected results
- Test data requirements
- Edge cases and alternative flows

## Project Structure

```
src/
├── mastra/
│   ├── agents/          # AI agents for different tasks
│   ├── tools/           # Reusable tools and utilities
│   ├── workflows/       # Workflow orchestrations
│   ├── index.ts         # Main Mastra configuration
│   └── mcp-config.ts    # Model Context Protocol config
test-inputs/             # Sample markdown input files
test-outputs/            # Generated test case outputs
```

## Technologies Used

- **Mastra**: AI agent orchestration framework
- **TypeScript**: Type-safe development
- **Node.js**: Runtime environment
- **Google AI SDK**: AI model integration
- **Google Sheets API**: Spreadsheet integration
- **Zod**: Schema validation

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests if applicable
5. Submit a pull request

## License

ISC License

## Support

For questions or issues, please open an issue on the GitHub repository.
