import pytest
import requests as req
from time import sleep
import os
import json

domain = "http://local.deglazd.com:3000"
email = "test@deglazd.com"
password = "password123"

sleepTime = 0.8

##################  /restaurants  #########################

def test_create_restaurant(setup_test_account, log_in, cleanup_test_account, cleanup_test_restaurant):
    sleep(sleepTime)
    token = log_in
    res = req.post(
        domain+"/restaurants",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "name":"Automated Test restaurant",
        }
    )

    cleanup_test_restaurant(token, res.json()["restaurant"]["id"])

    assert res.status_code == 201

def test_create_restaurant_missing_name(setup_test_account, log_in, cleanup_test_account):
    token = log_in
    sleep(sleepTime)
    res = req.post(
        domain+"/restaurants",
        headers={"Authorization": f"Bearer {token}"},
        json={
            # missing name "name":"Automated Test restaurant",
            "description":"This is my automated test restaurant"
        }
    )

    assert res.status_code == 400

def test_get_all_restaurants(setup_test_account, setup_test_restaurant, cleanup_test_account, cleanup_test_restaurant):
    token, restaurant_id = setup_test_restaurant

    sleep(sleepTime)
    res = req.get(
        domain+f"/restaurants/",
        headers={"Authorization": f"Bearer {token}"},
    )

    cleanup_test_restaurant(token, restaurant_id)

    assert res.status_code == 200
    assert res.json()[0]["id"] == restaurant_id

def test_get_restaurants_token_errors(setup_test_account, setup_test_restaurant, cleanup_test_account, cleanup_test_restaurant ):
    token, restaurant_id = setup_test_restaurant

    sleep(sleepTime)
    res = req.get(
        domain+f"/restaurants/",
        # no token headers={"Authorization": f"Bearer {token}"},
    )

    cleanup_test_restaurant(token, restaurant_id)

    assert res.status_code == 401

    sleep(sleepTime)
    res = req.get(
        domain+f"/restaurants/",
        headers={"Authorization": f"Bearer WrongToken"},   # wrong token
    )

    assert res.status_code == 401

def test_get_restaurant_by_id(setup_test_account, setup_test_restaurant, cleanup_test_account, cleanup_test_restaurant):
    token, restaurant_id = setup_test_restaurant

    sleep(sleepTime)
    res = req.get(
        domain+f"/restaurants/{restaurant_id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    cleanup_test_restaurant(token, restaurant_id)

    print(res.json())

    assert res.status_code == 200
    assert res.json()["restaurant"]["id"] == restaurant_id

def test_get_restaurant_by_id_token_errors(setup_test_account, setup_test_restaurant, cleanup_test_account, cleanup_test_restaurant):
    token, restaurant_id = setup_test_restaurant

    sleep(sleepTime)
    res = req.get(
        domain+f"/restaurants/{restaurant_id}",
        # no token headers={"Authorization": f"Bearer {token}"},
    )

    cleanup_test_restaurant(token, restaurant_id)

    assert res.status_code == 401

    sleep(sleepTime)
    res = req.get(
        domain+f"/restaurants/{restaurant_id}",
        headers={"Authorization": f"Bearer WrongToken"},   # wrong token
    )

    assert res.status_code == 401

def test_put_restaurant(setup_test_account, setup_test_restaurant, cleanup_test_account, cleanup_test_restaurant):
    token, restaurant_id = setup_test_restaurant

    rename = "My renamed restaurant"

    sleep(sleepTime)
    res = req.put(
        domain+f"/restaurants/{restaurant_id}",
        headers={"Authorization": f"Bearer {token}"},
        json={"name":rename}
    )

    cleanup_test_restaurant(token, restaurant_id)

    assert res.status_code == 200
    assert res.json()["restaurant"]["id"] == restaurant_id
    assert res.json()["restaurant"]["name"] == rename

    sleep(sleepTime)
    res = req.get(
        domain+f"/restaurants/{restaurant_id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert res.json()["restaurant"]["name"] == rename

def test_put_restaurant_not_found(setup_test_account, log_in, cleanup_test_account):
    token = log_in

    sleep(sleepTime)
    res = req.put(
        domain+f"/restaurants/938245217",
        headers={"Authorization": f"Bearer {token}"},
        json={"name":"rename"}
    )

    assert res.status_code == 404

def test_delete_restaurant(setup_test_account, setup_test_restaurant, cleanup_test_account):
    token, restaurant_id = setup_test_restaurant

    sleep(sleepTime)
    res = req.delete(
        domain+f"/restaurants/{restaurant_id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert res.status_code == 200

    # confirm restaurant has been deleted
    sleep(sleepTime)
    res = req.get(
        domain+f"/restaurants/{restaurant_id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert res.status_code == 404

def test_delete_restaurant_no_token(setup_test_account, setup_test_restaurant, cleanup_test_account, cleanup_test_restaurant):
    token, restaurant_id = setup_test_restaurant
    cleanup_test_restaurant(token, restaurant_id)

    sleep(sleepTime)
    res = req.delete(
        domain+f"/restaurants/{restaurant_id}",
        # headers={"Authorization": f"Bearer {token}"}, no token
    )

    assert res.status_code == 401

    # check the restaurant still exists
    sleep(sleepTime)
    res = req.get(
        domain+f"/restaurants/{restaurant_id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert res.status_code == 200

def test_delete_restaurant_invalid_token(setup_test_account, setup_test_restaurant, cleanup_test_account, cleanup_test_restaurant):
    token, restaurant_id = setup_test_restaurant
    cleanup_test_restaurant(token, restaurant_id)

    sleep(sleepTime)
    res = req.delete(
        domain+f"/restaurants/{restaurant_id}",
        headers={"Authorization": f"Bearer 1776119someRandom41648Token12303"},
    )

    assert res.status_code == 401

    # check the restaurant still exists
    sleep(sleepTime)
    res = req.get(
        domain+f"/restaurants/{restaurant_id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert res.status_code == 200