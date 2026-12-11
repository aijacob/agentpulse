# Trace LangChain chains, tools and retrievers with AgentPulse

`AgentPulseCallbackHandler` turns LangChain callbacks into AgentPulse spans:

| LangChain run | AgentPulse span |
| --- | --- |
| Top-level chain or runnable | trace + `agent` span |
| Nested chain, runnable, parser | `function` span |
| Chat model, LLM | `llm` span, with model, provider and token usage when the provider reports it |
| Tool | `tool` span |
| Retriever | `retrieval` span, with document excerpts |

Errors in any run are recorded on its span and on the trace.

## Install

```bash
pip install "agentpulse[langchain] @ git+https://github.com/aijacob/agentpulse#subdirectory=sdks/python"
# or, from a checkout: pip install ./sdks/python langchain-core
```

## Use

```python
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.output_parsers import StrOutputParser
from langchain_openai import ChatOpenAI

from agentpulse import AgentPulse
from agentpulse.integrations.langchain import AgentPulseCallbackHandler

pulse = AgentPulse()
handler = AgentPulseCallbackHandler(pulse.agent("RAG bot", framework="langchain"))

chain = ChatPromptTemplate.from_messages([("user", "{question}")]) | ChatOpenAI(model="gpt-4o-mini") | StrOutputParser()
chain.invoke({"question": "What changed in v2?"}, config={"callbacks": [handler]})
```

Pass the handler per call (`config={"callbacks": [...]}`) or attach it when you build a component with `.with_config(callbacks=[handler])`.

- `AgentPulseCallbackHandler(agent)`: top-level runs become traces of that agent.
- `AgentPulseCallbackHandler(pulse)`: traces without an agent.
- Inside an existing `with agent.trace(...)` block, LangChain runs attach to that trace instead of starting a new one.
- `capture_payloads=False` keeps prompts, documents and outputs out of AgentPulse.

## Example

[examples/langchain-agent](../../examples/langchain-agent) runs offline with a fake chat model, or with OpenAI when `OPENAI_API_KEY` is set.

LangChain.js is not covered by a handler yet; use the TypeScript SDK with `observeOpenAI` or manual spans.
