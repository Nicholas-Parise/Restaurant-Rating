import pytest
import requests as req
from time import sleep
import os
import json

domain = "http://local.deglazd.com:3000"
email = "test@deglazd.com"
password = "password123"

sleepTime = 0.8

@pytest.fixture
def reset_test_account_state(request):
    sleep(sleepTime)
    res = req.post(
        domain+"/auth/login",
        json={
            "email":email,
            "password":password
        }
    )

    if not "token" in res.json(): return    # no need to reset account since it doesn't exist
    token = res.json()["token"]

    sleep(sleepTime)
    res = req.delete(
        domain+"/users",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "password":password
        }
    )

@pytest.fixture
def cleanup_test_account(request):
    token = None

    def _method(tok):
        nonlocal token
        token = tok

    yield _method
    sleep(sleepTime)

    if token is None:
        res = req.post(
            domain+"/auth/login",
            json={
                "email":email,
                "password":password
            }
        )
        token = res.json()["token"]

    sleep(sleepTime)
    res = req.delete(
        domain+"/users",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "password":password
        }
    )

@pytest.fixture
def setup_test_account(request):
    sleep(sleepTime)
    res = req.post(
        domain+"/auth/register",
        json={
            "email":email,
            "password":password,
            "displayName":"Automated Test Account",
            "notifications":False
        }
    )

@pytest.fixture
def log_in():
    sleep(sleepTime)
    res = req.post(
        domain+"/auth/login",
        json={
            "email":email,
            "password":password,
        }
    )
    return res.json()["token"]


@pytest.fixture
def setup_test_list(request):
    sleep(sleepTime)
    res = req.post(
        domain+"/auth/login",
        json={
            "email":email,
            "password":password,
        }
    )
    token = res.json()["token"] 

    sleep(sleepTime)
    res = req.post(
        domain+"/lists",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "name":"Automated list",
        }
    )
    return token, res.json()["list"]["id"]

@pytest.fixture
def cleanup_test_list(request):
    list_id = None
    token = None
    def _method(tok, e_id):
        nonlocal list_id
        nonlocal token
        list_id = e_id
        token = tok

    yield _method

    assert list_id is not None # list_id must not be none!

    sleep(sleepTime)
    res = req.delete(
        domain+f"/lists/{list_id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    # check that the restaurant no longer exists
    sleep(sleepTime)
    res = req.get(
        domain+f"/lists/{list_id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert res.status_code == 404

@pytest.fixture
def setup_test_restaurant(request):
    sleep(sleepTime)
    res = req.post(
        domain+"/auth/login",
        json={
            "email":email,
            "password":password,
        }
    )
    token = res.json()["token"] 

    sleep(sleepTime)
    res = req.post(
        domain+"/restaurants",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "name":"Automated Test restaurant",
        }
    )
    return token, res.json()["restaurant"]["id"]

@pytest.fixture
def cleanup_test_restaurant(request):
    restaurant_id = None
    token = None

    def _method(tok, w_id):
        nonlocal restaurant_id
        nonlocal token
        restaurant_id = w_id
        token = tok

    yield _method

    assert restaurant_id is not None # restaurant_id must not be none!

    sleep(sleepTime)
    res = req.delete(
        domain+f"/restaurants/{restaurant_id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    # check that the restaurant no longer exists
    sleep(sleepTime)
    res = req.get(
        domain+f"/restaurants/{restaurant_id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert res.status_code == 404


@pytest.fixture
def cleanup_test_review(request):
    review_id = None
    token = None

    def _method(tok, i_id):
        nonlocal review_id
        nonlocal token
        review_id = i_id
        token = tok

    yield _method

    assert review_id is not None # review_id must not be none!

    sleep(sleepTime)
    res = req.delete(
        domain+f"/reviews/{review_id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    # check that the review no longer exists
    sleep(sleepTime)
    res = req.get(
        domain+f"/reviews/{review_id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert res.status_code == 404

# create both a restaurant and an review
@pytest.fixture
def setup_test_review_full(request):
    sleep(sleepTime)
    res = req.post(
        domain+"/auth/login",
        json={
            "email":email,
            "password":password,
        }
    )
    token = res.json()["token"] 

    sleep(sleepTime)
    res = req.post(
        domain+"/restaurants",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "name":"Automated Test restaurant For review Testing",
        }
    )

    restaurant_id = res.json()["restaurant"]["id"]
    assert res.status_code == 201

    sleep(sleepTime)
    res = req.post(
        domain+f"/reviews/",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "name": "Automated Test review - Fixture",
            "restaurants_id": restaurant_id,
            "score": 1,
            "description": "Will anyone ever see THIS?"
        }
    )

    review_id = res.json()["review"]["id"]
    assert res.status_code == 201

    return token, restaurant_id, review_id


# delete both the review and restaurant
@pytest.fixture
def cleanup_test_review_full(request):
    token = None
    restaurant_id = None
    review_id = None
    
    def _method(tok, w_id, i_id):
        nonlocal token
        nonlocal review_id
        nonlocal restaurant_id
        token = tok
        restaurant_id = w_id
        review_id = i_id
        
    yield _method

    assert token is not None # token must not be none!
    assert restaurant_id is not None # restaurant_id must not be none!
    assert review_id is not None # review_id must not be none!

    sleep(sleepTime)
    res = req.delete(
        domain+f"/reviews/{review_id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    # check that the review no longer exists
    sleep(sleepTime)
    res = req.get(
        domain+f"/reviews/{review_id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert res.status_code == 404

    sleep(sleepTime)
    res = req.delete(
        domain+f"/restaurants/{restaurant_id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    # check that the restaurant no longer exists
    sleep(sleepTime)
    res = req.get(
        domain+f"/restaurants/{restaurant_id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert res.status_code == 404


# create both a restaurant and multiple reviews
@pytest.fixture
def setup_test_review_full_multi(request):
    sleep(sleepTime+1)
    res = req.post(
        domain+"/auth/login",
        json={
            "email":email,
            "password":password,
        }
    )
    token = res.json()["token"] 

    sleep(sleepTime+1)
    res = req.post(
        domain+"/restaurants",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "name":"Automated Test restaurant For review Testing",
        }
    )

    restaurant_id = res.json()["restaurant"]["id"]
    assert res.status_code == 201

    review_ids = []

    for i in range(5):
        sleep(sleepTime+1)
        res = req.post(
            domain+f"/reviews/",
            headers={"Authorization": f"Bearer {token}"},
            json={
                "name": f"Automated Test review - Multi {i}",
                "restaurants_id": restaurant_id,
                "quantity": 1,
            }
        )
        review_ids.append(res.json()["review"]["id"])
        assert res.status_code == 201
    

    return token, restaurant_id, review_ids

# delete both the review and restaurant
@pytest.fixture
def cleanup_test_review_full_multi(request):
    token = None
    restaurant_id = None
    review_ids = None # list if review IDs
    
    def _method(tok, w_id, i_ids):
        nonlocal token
        nonlocal restaurant_id
        nonlocal review_ids
        token = tok
        restaurant_id = w_id
        review_ids = i_ids
        
    yield _method

    assert token is not None # token must not be none!
    assert restaurant_id is not None # restaurant_id must not be none!
    assert review_ids is not None # review_id must not be none!

    for review_id in review_ids:
        sleep(sleepTime+1)
        res = req.delete(
            domain+f"/reviews/{review_id}",
            headers={"Authorization": f"Bearer {token}"},
        )

        # check that the review no longer exists
        sleep(sleepTime+1)
        res = req.get(
            domain+f"/reviews/{review_id}",
            headers={"Authorization": f"Bearer {token}"},
        )

        assert res.status_code == 404

    # delete restaurant
    sleep(sleepTime+1)
    res = req.delete(
        domain+f"/restaurants/{restaurant_id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    # check that the restaurant no longer exists
    sleep(sleepTime+1)
    res = req.get(
        domain+f"/restaurants/{restaurant_id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert res.status_code == 404
