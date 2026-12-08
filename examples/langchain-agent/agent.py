"""A LangChain chain traced with AgentPulseCallbackHandler.

Runs offline with a fake chat model, or with OpenAI when OPENAI_API_KEY is set:

    pip install ../../sdks/python "langchain-core>=0.3"   # plus langchain-openai for the real model
    AGENTPULSE_API_KEY=ap_live_... python agent.py
"""

import os

from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate

from agentpulse import AgentPulse
from agentpulse.integrations.langchain import AgentPulseCallbackHandler

if os.environ.get("OPENAI_API_KEY"):
    from langchain_openai import ChatOpenAI  # type: ignore[import-not-found]

    model = ChatOpenAI(model=os.environ.get("OPENAI_MODEL", "gpt-4o-mini"))
else:
    from langchain_core.language_models.fake_chat_models import FakeListChatModel

    model = FakeListChatModel(responses=["Observability means seeing what a system does from its outputs."])

pulse = AgentPulse()
if not pulse.enabled:
    raise SystemExit("Set AGENTPULSE_API_KEY (and AGENTPULSE_ENDPOINT if needed).")

handler = AgentPulseCallbackHandler(pulse.agent("Explainer (example)", framework="langchain"))
chain = ChatPromptTemplate.from_messages([("system", "Answer in one sentence."), ("user", "{question}")]) | model | StrOutputParser()

print(chain.invoke({"question": "What is observability?"}, config={"callbacks": [handler]}))
pulse.shutdown()
