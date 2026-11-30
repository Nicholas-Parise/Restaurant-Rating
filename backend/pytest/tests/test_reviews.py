import pytest
import requests as req
from time import sleep
import os
import json

domain = "http://local.deglazd.com:3000"
email = "test@deglazd.com"
password = "password123"

sleepTime = 0.8

##################  /reviews  #########################

def test_create_review(setup_test_account, setup_test_restaurant, cleanup_test_account, cleanup_test_restaurant, cleanup_test_review):
    token, restaurant_id = setup_test_restaurant
    
    sleep(sleepTime)
    res = req.post(
        domain+f"/reviews",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "name": "Automated Test review - Create",
            "restaurants_id": restaurant_id,
            "score": 1,
            "description": "Will anyone ever see this?"
        }
    )

    review_id = res.json()["review"]["id"]
    cleanup_test_review(token, review_id)
    cleanup_test_restaurant(token, restaurant_id) # pass values for cleanup

    assert res.status_code == 201

def test_get_review_by_id(setup_test_account, setup_test_review_full, cleanup_test_account, cleanup_test_review_full):
    token, restaurant_id, review_id = setup_test_review_full

    sleep(sleepTime)
    res = req.get(
        domain+f"/reviews/{review_id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    cleanup_test_review_full(token, restaurant_id, review_id)

    assert res.status_code == 200
    assert res.json()["id"] == review_id

def test_put_single_review(setup_test_account, setup_test_review_full, cleanup_test_account, cleanup_test_review_full):
    token, restaurant_id, review_id = setup_test_review_full

    updated_name = "Updated test review name"
    updated_description = "Updated test review description"

    sleep(sleepTime)
    res = req.put(
        domain+f"/reviews/{review_id}",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "name": updated_name,
            "description": updated_description
        }
    )

    cleanup_test_review_full(token, restaurant_id, review_id)

    assert res.status_code == 201
    assert res.json()["review"]["id"] == review_id
    assert res.json()["review"]["name"] == updated_name
    assert res.json()["review"]["description"] == updated_description

def test_put_multi_review(setup_test_account, setup_test_review_full_multi, cleanup_test_account, cleanup_test_review_full_multi):
    token, restaurant_id, review_ids = setup_test_review_full_multi

    updated_reviews = []
    updated_name_prefix = "Updated review: "

    # reverse the priority order and update names
    for i, review_id in enumerate(review_ids):
        updated_reviews.append(
            {
                "id": review_id,
                "name": updated_name_prefix+str(review_id),
                "priority": len(review_ids) - i,
            }
        )

    sleep(sleepTime)
    res = req.put(
        domain+f"/reviews",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "reviews": updated_reviews
        }
    )

    cleanup_test_review_full_multi(token, restaurant_id, review_ids)

    assert res.status_code == 201

    sleep(sleepTime)
    res = req.get(
        domain+f"/restaurants/{restaurant_id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert res.status_code == 200

    returned_reviews = res.json()["reviews"]

    # check priorites were reversed as expected
    for i, review in enumerate(returned_reviews):
        assert review_ids[-1*(i+1)] == review["id"]
        

    # check that names were updated
    for review in returned_reviews:
        assert review["name"] == updated_name_prefix+str(review["id"])

def test_delete_review(setup_test_account, setup_test_review_full, cleanup_test_account, cleanup_test_restaurant):
    token, restaurant_id, review_id = setup_test_review_full

    cleanup_test_restaurant(token, restaurant_id)   # pass in before any asserts

    sleep(sleepTime)
    res = req.delete(
        domain+f"/reviews/{review_id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert res.status_code == 200

    # check that the review no longer exists
    sleep(sleepTime)
    res = req.get(
        domain+f"/reviews/{review_id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert res.status_code == 404

def test_delete_review_no_token(setup_test_account, setup_test_review_full, cleanup_test_account, cleanup_test_review_full):
    token, restaurant_id, review_id = setup_test_review_full

    cleanup_test_review_full(token, restaurant_id, review_id)   # pass in before any asserts

    sleep(sleepTime)
    res = req.delete(
        domain+f"/reviews/{review_id}",
        # headers={"Authorization": f"Bearer {token}"}, no token
    )

    assert res.status_code == 401

    # check that the review still exists
    sleep(sleepTime)
    res = req.get(
        domain+f"/reviews/{review_id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert res.status_code == 200

def test_delete_review_invalid_token(setup_test_account, setup_test_review_full, cleanup_test_account, cleanup_test_review_full):
    token, restaurant_id, review_id = setup_test_review_full

    cleanup_test_review_full(token, restaurant_id, review_id)   # pass in before any asserts

    sleep(sleepTime)
    res = req.delete(
        domain+f"/reviews/{review_id}",
        headers={"Authorization": f"Bearer 1678319someRandom419248Token142393"}, # invalid token
    )

    assert res.status_code == 401

    # check that the review still exists
    sleep(sleepTime)
    res = req.get(
        domain+f"/reviews/{review_id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert res.status_code == 200


