//go:build bbxlean

package bridge

import "context"

const leanBuild = true
const mcpCommandUsage = "mcp serve"

// No token metadata is emitted in Lean. Keep the vocabulary out of the import graph.
func countTextTokens(string) int { return 0 }

// Keep readability and its HTML parser out of Lean, including package initializers.
func extractContentRequest(context.Context, object, func(context.Context, string, object) (object, error)) (object, error) {
	return failure("", "INVALID_REQUEST", "Article extraction is unavailable in BBX Lean."), nil
}

func (*mcpSession) extractContent(context.Context, object, object, string) (object, error) {
	return mcpErrorResult("INVALID_REQUEST", "Article extraction is unavailable in BBX Lean."), nil
}
