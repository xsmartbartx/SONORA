from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)

def test_health():
    response = client.get('/health')
    assert response.status_code == 200
    assert response.json()['status'] == 'ok'

def test_generation_is_explicitly_unconfigured():
    response = client.post('/v1/generations', json={'prompt': 'ambient electronic texture'})
    assert response.status_code == 200
    assert response.json()['status'] == 'not_configured'
