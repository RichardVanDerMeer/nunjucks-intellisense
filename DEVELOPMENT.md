# Development Workflow

## Before Completing Any Feature

Always follow these steps before marking a feature as complete:

### 1. Run Tests
```bash
pnpm run test
```

**Note:** Some validation tests may fail in the test environment due to VSCode event timing issues, even though the functionality works correctly in real usage. See [TEST_STATUS.md](TEST_STATUS.md) for details.

At minimum, ensure the core nested macro tests pass:
- "Should handle nested macro calls without validation errors"
- "Should handle deeply nested macro calls"

If any tests fail:
- Check if it's a known test environment limitation (see TEST_STATUS.md)
- Fix actual implementation issues if found
- Re-run tests until all critical tests pass

### 2. Build Extension
```bash
pnpm run compile
```

Ensure the extension compiles without errors. If there are compilation errors:
- Fix TypeScript errors
- Re-run compilation until successful

### 3. Lint Check
```bash
pnpm run lint
```

Ensure there are no linting errors. Fix any reported issues.

### 4. Manual Verification (Optional but Recommended)
- Open a test .njk file
- Verify IntelliSense works correctly
- Test the specific feature you implemented
- Ensure no regressions in existing features

## Quick Pre-Commit Check

Run the pretest script which combines all checks:
```bash
pnpm run pretest
```

This will:
1. Compile tests
2. Compile extension
3. Run linter

Then run tests separately:
```bash
pnpm run test
```

## Testing New Features

When implementing a new feature:

1. **Write tests first** (TDD approach recommended)
   - Create test cases that cover the new functionality
   - Include edge cases
   - Test error scenarios

2. **Implement the feature**
   - Write the minimal code to make tests pass
   - Keep code clean and maintainable

3. **Run full test suite**
   - Ensure all existing tests still pass
   - Verify new tests pass

4. **Update documentation**
   - Update README.md if needed
   - Update CHANGELOG.md
   - Add JSDoc comments

## CI/CD Integration

Consider setting up GitHub Actions or similar CI to automatically:
- Run tests on every push
- Run tests on pull requests
- Block merges if tests fail
- Build extension and verify compilation

## Test Coverage

Aim for high test coverage:
- All public APIs should have tests
- Edge cases should be covered
- Error handling should be tested
- Integration tests for complex workflows
