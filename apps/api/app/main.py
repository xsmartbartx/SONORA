from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.schemas import GenerationRequest, GenerationResponse
from app.providers.demo import DemoProvider

app = FastAPI(title='SONORA API', version='0.1.0')
app.add_middleware(CORSMiddleware, allow_origins=['http://localhost:1420', 'tauri://localhost'], allow_credentials=False, allow_methods=['GET', 'POST'], allow_headers=['Content-Type'])
provider = DemoProvider()

@app.get('/health')
async def health():
    return {'status': 'ok', 'service': 'sonora-api'}

@app.post('/v1/generations', response_model=GenerationResponse)
async def create_generation(request: GenerationRequest):
    result = await provider.generate(request)
    return GenerationResponse(id=result.job_id, status=result.status, provider=result.provider, message=result.message)
