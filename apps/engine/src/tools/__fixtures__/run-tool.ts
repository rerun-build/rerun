import type { InferToolInput, InferToolOutput, Tool, ToolExecutionOptions } from 'ai'

const A_CALL: ToolExecutionOptions = { toolCallId: 'call', messages: [] }

// Runs a tool the way the model's call would, with its input and output typed from the tool itself.
// `options` goes to the tool as it is: a test that hands it `{}` keeps a call with no id.
export async function runTool<T extends Tool>(tool: T | undefined, input: InferToolInput<T>, options: Partial<ToolExecutionOptions> = A_CALL): Promise<InferToolOutput<T>> {
    if (!tool?.execute) throw new Error('this tool has no execute')
    return (await tool.execute(input, options as ToolExecutionOptions)) as InferToolOutput<T>
}
